import { BRAKE, GAS, VOLT_LEFT, VOLT_RIGHT, TURN } from "./input.js";
import type { Compiled } from "./level.js";
import { PI, TAU, cos, length, sin } from "./math.js";
import {
  BODY_UP,
  DT,
  HEAD_AHEAD,
  HEAD_RADIUS,
  HEAD_UP,
  OBJECT_RADIUS,
  VOLT_GAP,
  VOLT_LENGTH,
  WHEEL_DX,
  WHEEL_DY,
  WHEEL_RADIUS,
  runaway,
  type Bike,
} from "./bike-state.js";
import { touchesGround, WHEEL_MASS, wheelStep } from "./wheel-contact.js";
export {
  BIKE_KEYS,
  BODY_UP,
  DT,
  GRAVITY_DOWN,
  HEAD_AHEAD,
  HEAD_RADIUS,
  HEAD_UP,
  OBJECT_RADIUS,
  WHEEL_DX,
  WHEEL_DY,
  WHEEL_RADIUS,
  resetBike,
  validBike,
  type Bike,
  type BikeKey,
} from "./bike-state.js";

const FRAME_MASS = 200,
  FRAME_INERTIA = 60.5;
const GRAVITY = 10;
const SPRING = 10000,
  DAMPING = 1000;
const BODY_SPRING = 50000,
  BODY_DAMPING = 3000;
const GAS_TORQUE = 600,
  GAS_TOP_SPIN = 110;
const BRAKE_SPRING = 1000,
  BRAKE_DAMPING = 100;
const VOLT_SPIN = 12,
  VOLT_BLEED = 3;
/** The rider's body point stays inside this region of the frame, in the frame's axes with x towards the bike's back. */
const LEAN_AX = -0.35,
  LEAN_AY = 0.13,
  LEAN_NX = -0.23 / 0.5413871073455666,
  LEAN_NY = 0.49 / 0.5413871073455666,
  LEAN_TOP = 0.48,
  LEAN_FRONT = -0.5,
  LEAN_BACK = 0.26;

/** What a step did, as flags. */
export const DIED = 1,
  FLOWER = 2;
export interface Outcome {
  flags: number;
  /** The rider's apples after the step, one bit each in the level's apple order. */
  taken: bigint;
}

/** Which way gravity pulls, by `gravity`: 0 up, 1 down, 2 left, 3 right. */
const GX = [0, 0, -1, 1],
  GY = [1, -1, 0, 0];

/** `angle` brought back towards (−π, π] by one turn, as the original does once a step. */
const wrap = (angle: number): number =>
  angle < -PI ? angle + TAU : angle > PI ? angle - TAU : angle;

const brakeTorque = (
  bike: Bike,
  rotation: number,
  spin: number,
  relative: number,
): number =>
  -BRAKE_SPRING * (rotation - (bike.frot + relative)) -
  BRAKE_DAMPING * (spin - bike.fspin);

// The suspension's answer for one wheel, written here by `suspension` and read straight after: wheel force, frame
// force, frame torque.
let wfx = 0,
  wfy = 0,
  ffx = 0,
  ffy = 0,
  ftq = 0;

/**
 * The spring and damper between the frame and one wheel, plus the reaction to the wheel's drive torque `tq`, which
 * pushes the wheel's hub one way and the frame the other.
 */
function suspension(
  b: Bike,
  wx: number,
  wy: number,
  wvx: number,
  wvy: number,
  restX: number,
  restY: number,
  tq: number,
): void {
  const dx = b.fx + restX - wx,
    dy = b.fy + restY - wy;
  let sx = 0,
    sy = 0;
  if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
    sx = dx * SPRING;
    sy = dy * SPRING;
  }
  const restLength = length(restX, restY);
  // rot90(unit(rest)) = (−rest.y, rest.x) / |rest|
  const ts = -restLength * ((dx * -restY + dy * restX) / restLength) * SPRING;
  const rx = wx - b.fx,
    ry = wy - b.fy;
  const rl = length(rx, ry) || 1e-9;
  const nx = rx / rl,
    ny = ry / rl;
  // rp = rot90(r), pn = rot90(n)
  const rpx = -ry,
    rpy = rx,
    pnx = -ny,
    pny = nx;
  const vx = b.fvx + rpx * b.fspin - wvx,
    vy = b.fvy + rpy * b.fspin - wvy;
  const along = (vx * nx + vy * ny) * DAMPING,
    across = (vx * pnx + vy * pny) * DAMPING;
  const d1x = along * nx,
    d1y = along * ny,
    d2x = across * pnx,
    d2y = across * pny;
  const tx = pnx * (tq / rl),
    ty = pny * (tq / rl);
  wfx = sx + d1x + d2x - tx;
  wfy = sy + d1y + d2y - ty;
  ffx = -wfx;
  ffy = -wfy;
  ftq = ts - (d2x * rpx + d2y * rpy);
}

/** The step's answer, reused: the caller reads it before the next step. */
const outcome: Outcome = { flags: 0, taken: 0n };

/**
 * One step of `bike` on `level` with `bits` held and `pressed` gone down this step. `taken` is the rider's apples
 * before it; the answer carries them after it and whether the rider died or reached the flower with all of them.
 */
export function stepBike(
  level: Compiled,
  b: Bike,
  bits: number,
  pressed: number,
  taken: bigint,
): Outcome {
  outcome.flags = 0;
  outcome.taken = taken;
  if (pressed & TURN) b.flipped = 1 - b.flipped;
  const ax = cos(b.frot),
    ay = sin(b.frot),
    ux = -ay,
    uy = ax;
  const gas = (bits & GAS) !== 0,
    brake = (bits & BRAKE) !== 0;
  if (brake && !b.braking) {
    b.relL = b.lrot - b.frot;
    b.relR = b.rrot - b.frot;
  }
  b.braking = brake ? 1 : 0;
  let tqL = 0,
    tqR = 0;
  if (gas) {
    if (b.flipped) {
      if (b.lspin > -GAS_TOP_SPIN) tqL = -GAS_TORQUE;
    } else if (b.rspin < GAS_TOP_SPIN) tqR = GAS_TORQUE;
  }
  if (brake) {
    tqL = brakeTorque(b, b.lrot, b.lspin, b.relL);
    tqR = brakeTorque(b, b.rrot, b.rspin, b.relR);
  } else {
    b.lrot = wrap(b.lrot);
    b.rrot = wrap(b.rrot);
  }
  suspension(
    b,
    b.lx,
    b.ly,
    b.lvx,
    b.lvy,
    ax * -WHEEL_DX + ux * WHEEL_DY,
    ay * -WHEEL_DX + uy * WHEEL_DY,
    tqL,
  );
  const lfx = wfx,
    lfy = wfy;
  let bodyFx = ffx,
    bodyFy = ffy,
    bodyTq = ftq;
  suspension(
    b,
    b.rx,
    b.ry,
    b.rvx,
    b.rvy,
    ax * WHEEL_DX + ux * WHEEL_DY,
    ay * WHEEL_DX + uy * WHEEL_DY,
    tqR,
  );
  const rfx = wfx,
    rfy = wfy;
  bodyFx += ffx;
  bodyFy += ffy;
  bodyTq += ftq;

  volts(b, bits);

  const gx = GX[b.gravity]!,
    gy = GY[b.gravity]!;
  // The rider's body point: a stiff spring to its seat above the frame, damped against the seat's own motion.
  lean(b, ax, ay, ux, uy);
  {
    const ox = b.bx - b.fx,
      oy = b.by - b.fy;
    const fx =
      (b.fx + ux * BODY_UP - b.bx) * BODY_SPRING -
      (b.bvx - (b.fvx - oy * b.fspin)) * BODY_DAMPING +
      gx * FRAME_MASS * GRAVITY;
    const fy =
      (b.fy + uy * BODY_UP - b.by) * BODY_SPRING -
      (b.bvy - (b.fvy + ox * b.fspin)) * BODY_DAMPING +
      gy * FRAME_MASS * GRAVITY;
    b.bvx += (fx / FRAME_MASS) * DT;
    b.bvy += (fy / FRAME_MASS) * DT;
    b.bx += b.bvx * DT;
    b.by += b.bvy * DT;
  }
  // The frame never touches the ground: it only feels its springs and gravity.
  b.fspin += (bodyTq / FRAME_INERTIA) * DT;
  b.frot += b.fspin * DT;
  b.fvx += ((bodyFx + gx * FRAME_MASS * GRAVITY) / FRAME_MASS) * DT;
  b.fvy += ((bodyFy + gy * FRAME_MASS * GRAVITY) / FRAME_MASS) * DT;
  b.fx += b.fvx * DT;
  b.fy += b.fvy * DT;

  wheelStep(
    level,
    b,
    0,
    lfx + gx * WHEEL_MASS * GRAVITY,
    lfy + gy * WHEEL_MASS * GRAVITY,
    tqL,
  );
  wheelStep(
    level,
    b,
    1,
    rfx + gx * WHEEL_MASS * GRAVITY,
    rfy + gy * WHEEL_MASS * GRAVITY,
    tqR,
  );

  // The head rides on the body point, placed along the frame's axes as the step left them.
  const side = b.flipped ? HEAD_AHEAD : -HEAD_AHEAD;
  const nax = cos(b.frot),
    nay = sin(b.frot);
  b.hx = b.bx + side * nax - HEAD_UP * nay;
  b.hy = b.by + side * nay + HEAD_UP * nax;
  b.clock++;

  // Checked before the touch: a bike that left the world has no cell to look for edges in.
  if (runaway(b)) outcome.flags |= DIED;
  else touch(level, b);
  return outcome;
}

const VOLTS = [
  {
    input: VOLT_RIGHT,
    active: "voltR",
    at: "voltRAt",
    saved: "savedR",
    release: 1,
  },
  {
    input: VOLT_LEFT,
    active: "voltL",
    at: "voltLAt",
    saved: "savedL",
    release: -1,
  },
] as const;

/**
 * A volt: a kick of spin one way that is taken back a moment later, never leaving more spin that way than before it.
 * A held key can start again once the wait is over. Both keys can start together, after both old kicks are released.
 */
function volts(b: Bike, bits: number): void {
  const started =
    b.clock > b.lastVolt + VOLT_GAP ? bits & (VOLT_LEFT | VOLT_RIGHT) : 0;
  if (!started && !b.voltR && !b.voltL) return;
  const old = b.fspin;
  for (const volt of VOLTS) {
    if (!b[volt.active] || (!started && !(b.clock > b[volt.at] + VOLT_LENGTH)))
      continue;
    b.fspin += volt.release * VOLT_SPIN;
    if (volt.release * b.fspin > volt.release * b[volt.saved])
      b.fspin = b[volt.saved];
    if (volt.release * b.fspin > 0)
      b.fspin =
        volt.release === 1
          ? Math.max(0, b.fspin - VOLT_BLEED)
          : Math.min(0, b.fspin + VOLT_BLEED);
    b[volt.active] = 0;
  }
  if (!started) return;
  for (const volt of VOLTS) {
    if (!(started & volt.input)) continue;
    b[volt.at] = b.clock;
    b[volt.saved] = b.fspin;
    b[volt.active] = 1;
    b.fspin -= volt.release * VOLT_SPIN;
  }
  b.lastVolt = b.clock;
  const change = b.fspin - old;
  b.bvx += -(b.by - b.fy) * change;
  b.bvy += (b.bx - b.fx) * change;
}

/** Keeps the rider's body point inside its region of the frame; only its position is moved. */
function lean(b: Bike, ax: number, ay: number, ux: number, uy: number): void {
  const relX = b.bx - b.fx,
    relY = b.by - b.fy;
  let x = ax * relX + ay * relY,
    y = ux * relX + uy * relY;
  if (b.flipped) x = -x;
  const s = (x - LEAN_AX) * LEAN_NX + (y - LEAN_AY) * LEAN_NY;
  if (s < 0) {
    x -= LEAN_NX * s;
    y -= LEAN_NY * s;
  }
  if (y > LEAN_TOP) y = LEAN_TOP;
  if (x < LEAN_FRONT) x = LEAN_FRONT;
  if (x > LEAN_BACK) x = LEAN_BACK;
  if (x > 0 && y > 0) {
    const ratio = LEAN_TOP / LEAN_BACK;
    const e = ratio * ratio * x * x + y * y;
    if (e > LEAN_TOP * LEAN_TOP) {
      const k = LEAN_TOP / Math.sqrt(e);
      x *= k;
      y *= k;
    }
  }
  if (b.flipped) x = -x;
  b.bx = b.fx + ux * y + ax * x;
  b.by = b.fy + uy * y + ay * x;
}

const near = (
  x: number,
  y: number,
  r: number,
  ox: number,
  oy: number,
): boolean => length(x - ox, y - oy) < OBJECT_RADIUS + r;
/** Whether either wheel or the head touches the object at (`ox`, `oy`). */
const reaches = (b: Bike, ox: number, oy: number): boolean =>
  near(b.lx, b.ly, WHEEL_RADIUS, ox, oy) ||
  near(b.rx, b.ry, WHEEL_RADIUS, ox, oy) ||
  near(b.hx, b.hy, HEAD_RADIUS, ox, oy);

/**
 * What the bike touches after its step: the ground against the head and a killer against anything kill; an apple
 * is eaten (and may turn gravity); the flower finishes the run once every apple is eaten.
 */
function touch(level: Compiled, b: Bike): void {
  if (touchesGround(level, b.hx, b.hy, HEAD_RADIUS)) {
    outcome.flags |= DIED;
    return;
  }
  const objects = level.level.objects;
  for (const object of level.killers)
    if (reaches(b, object.x, object.y)) {
      outcome.flags |= DIED;
      return;
    }
  for (let bit = 0; bit < level.apples.length; bit++) {
    const mask = level.appleBits[bit]!;
    if (outcome.taken & mask) continue;
    const apple = objects[level.apples[bit]!]!;
    if (!reaches(b, apple.x, apple.y)) continue;
    outcome.taken |= mask;
    // An apple's gravity 1 to 4 is up, down, left, right: the bike's 0 to 3.
    if (apple.gravity) b.gravity = apple.gravity - 1;
  }
  if (outcome.taken !== level.allApples) return;
  for (const object of level.flowers)
    if (reaches(b, object.x, object.y)) {
      outcome.flags |= FLOWER;
      return;
    }
}
