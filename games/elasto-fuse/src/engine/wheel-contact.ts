import { DT, WHEEL_RADIUS, type Bike } from "./bike-state.js";
import { edgesNear, type Compiled } from "./level.js";
import { length } from "./math.js";

export const WHEEL_MASS = 10;
const WHEEL_INERTIA = 0.32;
/** A wheel is held this far inside a contact, leaves it only when moving away faster than `LEAVING`, and two touch points closer than `MERGE` are one. */
const SINK = 0.005,
  LEAVING = -0.01,
  MERGE = 0.1;
const CONTACT_EPSILON = 1e-12;

// The touch points of the last `contacts` call: how many (0 to 2) and where.
let touches = 0,
  p1x = 0,
  p1y = 0,
  p2x = 0,
  p2y = 0;
/**
 * Where a circle at (`x`, `y`) of radius `r` touches the level's edges: the closest point of each edge nearer than
 * `r`, the first two distinct ones in edge order. Points closer than `MERGE` are one point, their average.
 */
function contacts(level: Compiled, x: number, y: number, r: number): void {
  touches = 0;
  const edges = level.edges;
  for (const edge of edgesNear(level, x, y)) {
    const o = edge * 4;
    const ex = edges[o]!,
      ey = edges[o + 1]!,
      dx = edges[o + 2]! - ex,
      dy = edges[o + 3]! - ey;
    let t = ((x - ex) * dx + (y - ey) * dy) / (dx * dx + dy * dy);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ex + t * dx,
      qy = ey + t * dy;
    if (length(x - qx, y - qy) >= r) continue;
    if (touches === 0) {
      p1x = qx;
      p1y = qy;
      touches = 1;
    } else if (length(p1x - qx, p1y - qy) < MERGE) {
      p1x = (p1x + qx) * 0.5;
      p1y = (p1y + qy) * 0.5;
    } else {
      p2x = qx;
      p2y = qy;
      touches = 2;
      return;
    }
  }
}

export function touchesGround(
  level: Compiled,
  x: number,
  y: number,
  radius: number,
): boolean {
  contacts(level, x, y, radius);
  return touches > 0;
}

// The wheel being stepped, copied out of the bike and back so one routine serves both.
let wx = 0,
  wy = 0,
  wvx = 0,
  wvy = 0,
  wrot = 0,
  wspin = 0;

function pushOut(px: number, py: number): void {
  const dx = wx - px,
    dy = wy - py;
  const d = length(dx, dy);
  if (d < WHEEL_RADIUS - SINK && d > CONTACT_EPSILON) {
    const move = (WHEEL_RADIUS - SINK - d) / d;
    wx += dx * move;
    wy += dy * move;
  }
}
/** Whether the wheel presses on the point; if it does, its speed into the point is taken away (no bounce). */
function pressing(px: number, py: number, fx: number, fy: number): boolean {
  let nx = wx - px,
    ny = wy - py;
  const d = length(nx, ny) || CONTACT_EPSILON;
  nx /= d;
  ny /= d;
  const into = nx * wvx + ny * wvy;
  if (into > LEAVING && nx * fx + ny * fy > 0) return false;
  wvx -= nx * into;
  wvy -= ny * into;
  return true;
}
/** Does motion or force about this pivot carry the wheel towards its other contact? */
function movesTowardsContact(
  ox: number,
  oy: number,
  px: number,
  py: number,
  vx: number,
  vy: number,
  spin: number,
): boolean {
  const rx = wx - px,
    ry = wy - py;
  const d = length(rx, ry) || CONTACT_EPSILON;
  const tx = -ry / d,
    ty = rx / d;
  return (
    ((ox - px) * tx + (oy - py) * ty) * ((tx * vx + ty * vy) * d + spin) >= 0
  );
}
/** Rolling about a touch point without slipping: the spin follows the wheel's speed along the ground. */
function roll(
  px: number,
  py: number,
  fx: number,
  fy: number,
  tq: number,
): void {
  const rx = wx - px,
    ry = wy - py;
  const d = length(rx, ry) || CONTACT_EPSILON;
  const tx = -ry / d,
    ty = rx / d;
  wspin = (wvx * tx + wvy * ty) / WHEEL_RADIUS;
  wspin +=
    (((fx * tx + fy * ty) * WHEEL_RADIUS + tq) /
      (WHEEL_MASS * d * d + WHEEL_INERTIA)) *
    DT;
  wrot += wspin * DT;
  wvx = tx * (wspin * WHEEL_RADIUS);
  wvy = ty * (wspin * WHEEL_RADIUS);
  wx += wvx * DT;
  wy += wvy * DT;
}
function fly(fx: number, fy: number, tq: number): void {
  wspin += (tq / WHEEL_INERTIA) * DT;
  wrot += wspin * DT;
  wvx += (fx / WHEEL_MASS) * DT;
  wvy += (fy / WHEEL_MASS) * DT;
  wx += wvx * DT;
  wy += wvy * DT;
}

/**
 * The scratch wheel's step under the force (`fx`, `fy`) and the drive torque `tq`. Off the ground it flies. On one
 * touch point it rolls about it; on two it either turns away from one of them and rolls about the other, or is
 * wedged and does not move this step.
 */
function wheelMove(level: Compiled, fx: number, fy: number, tq: number): void {
  contacts(level, wx, wy, WHEEL_RADIUS);
  let n = touches,
    ax = p1x,
    ay = p1y;
  const bx = p2x,
    by = p2y;
  if (n === 0) return fly(fx, fy, tq);
  pushOut(ax, ay);
  if (n === 2) {
    pushOut(bx, by);
    const speed = length(wvx, wvy);
    let dropped = false;
    // At exactly the threshold neither rule applies. Above it the motion dominates; below it use force.
    if (speed > 1 || speed < 1) {
      const moving = speed > 1;
      const x = moving ? wvx : fx;
      const y = moving ? wvy : fy;
      const spin = moving ? wspin : tq;
      if (!movesTowardsContact(ax, ay, bx, by, x, y, spin)) {
        ax = bx;
        ay = by;
        dropped = true;
      } else if (!movesTowardsContact(bx, by, ax, ay, x, y, spin))
        dropped = true;
    }
    if (dropped || !pressing(bx, by, fx, fy)) n = 1;
  }
  if (pressing(ax, ay, fx, fy)) {
    if (n === 2) {
      wvx = 0;
      wvy = 0;
      wspin = 0;
      return;
    }
    return roll(ax, ay, fx, fy, tq);
  }
  if (n === 2) return roll(bx, by, fx, fy, tq);
  fly(fx, fy, tq);
}

/** One wheel's step: `which` is 0 for the left wheel, 1 for the right. */
export function wheelStep(
  level: Compiled,
  b: Bike,
  which: 0 | 1,
  fx: number,
  fy: number,
  tq: number,
): void {
  if (which === 0) {
    wx = b.lx;
    wy = b.ly;
    wvx = b.lvx;
    wvy = b.lvy;
    wrot = b.lrot;
    wspin = b.lspin;
    wheelMove(level, fx, fy, tq);
    b.lx = wx;
    b.ly = wy;
    b.lvx = wvx;
    b.lvy = wvy;
    b.lrot = wrot;
    b.lspin = wspin;
  } else {
    wx = b.rx;
    wy = b.ry;
    wvx = b.rvx;
    wvy = b.rvy;
    wrot = b.rrot;
    wspin = b.rspin;
    wheelMove(level, fx, fy, tq);
    b.rx = wx;
    b.ry = wy;
    b.rvx = wvx;
    b.rvy = wvy;
    b.rrot = wrot;
    b.rspin = wspin;
  }
}
