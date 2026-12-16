import { sweep } from "./collision.js";
import { MAPS, type MapId, type Platform } from "./maps.js";
import { BODY, HALF, S, type Tuning, type World } from "./world.js";
import { field, pull } from "./zones.js";
import {
  firstBombId,
  slotOfBomb,
  BOMB_CEILING,
  BOMB_DROP,
  BOMB_RADIUS,
  BOMBLET_FUSE,
  BOMBLET_POP,
  BOMBLET_SPREAD,
  BOMBLETS,
  CONTACT,
  CARRY,
  CHARGE_TICKS,
  FULL_SPEED,
  FUSE_TICKS,
  MAX_BOMB_SPEED,
  TAP_SPEED,
} from "./bomb-rules.js";

import type { Bomb } from "./bomb.js";

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
/**
 * Launch velocity toward an absolute aim point, before any clamping by
 * flight. A tap throws at TAP_SPEED, a full charge at FULL_SPEED, plus CARRY
 * of the keeper's velocity. Aim on the chest lobs forward at 45°. Subunits;
 * only +, −, ×, ÷ and sqrt, so every peer rounds identically.
 */
export function bombLaunch(
  charge: number,
  sx: number,
  sy: number,
  vx: number,
  vy: number,
  aimX: number,
  aimY: number,
  facing: -1 | 1,
): { vx: number; vy: number } {
  const t = clamp((charge - 1) / (CHARGE_TICKS - 1), 0, 1);
  const speed = ((TAP_SPEED + (FULL_SPEED - TAP_SPEED) * t) * S) / 60;
  let dx = aimX * S - sx,
    dy = aimY * S - sy,
    d = Math.sqrt(dx * dx + dy * dy);
  if (d < S) {
    dx = facing;
    dy = -1;
    d = Math.SQRT2;
  }
  const cap = MAX_BOMB_SPEED * S;
  return {
    vx: clamp(Math.round((dx / d) * speed + vx * CARRY), -cap, cap),
    vy: clamp(Math.round((dy / d) * speed + vy * CARRY), -cap, cap),
  };
}
const solidCache = new Map<MapId, Platform[]>();
/** Ledges are solid to bombs from every side, like orbs; walls and a far ceiling bound them. */
function solids(map: MapId): Platform[] {
  let list = solidCache.get(map);
  if (!list) {
    const r = BOMB_RADIUS,
      { width, height } = MAPS[map],
      tall = height - BOMB_CEILING + 1100;
    list = [
      ...MAPS[map].platforms,
      [-100, BOMB_CEILING - 100, 100, tall],
      [width, BOMB_CEILING - 100, 100, tall],
      [-100, BOMB_CEILING - 100, width + 200, 100],
    ].map(
      ([x, y, w, h]) => [x! - r, y! - r, w! + 2 * r, h! + 2 * r] as Platform,
    );
    solidCache.set(map, list);
  }
  return list;
}
const holds = ([px, py, w, h]: Platform, x: number, y: number) =>
  x > px * S && x < (px + w) * S && y > py * S && y < (py + h) * S;
/**
 * Where a bomb held at (x, y) enters flight, in subunits. A keeper rising
 * through a one-way ledge can hold it inside stone (or within a bomb radius
 * of it), and a sweep ignores a box it starts in, so the bomb starts one
 * subunit outside a face instead, like a resting bomb. Inflated boxes overlap
 * where stone meets stone (Neon Spire's pylons on the crown deck, the core
 * through the decks beside it, the hurdle on the floor), so a face of one box
 * can lie inside another: the bomb takes the nearest face of any box holding
 * it that no box holds, ties going to the earlier box, then up, down, left
 * and right. Where every such face is held it moves to the nearest and looks
 * again, at most four times, and then rises straight up out of each box in
 * turn, which always ends in the open. Where one box holds the point and its
 * nearest face is open, as everywhere on the 11B maps, this is 11B's rule.
 */
export function bombSpawn(
  x: number,
  y: number,
  map: MapId,
): { x: number; y: number } {
  const boxes = solids(map);
  for (let pass = 0; pass < 4; pass++) {
    let near: [number, number, number] | undefined,
      open: [number, number, number] | undefined;
    for (const box of boxes) {
      if (!holds(box, x, y)) continue;
      const [px, py, w, h] = box,
        left = px * S,
        right = (px + w) * S,
        top = py * S,
        bottom = (py + h) * S;
      const exits: [number, number, number][] = [
        [y - top, x, top - 1],
        [bottom - y, x, bottom + 1],
        [x - left, left - 1, y],
        [right - x, right + 1, y],
      ];
      for (const exit of exits) {
        if (!near || exit[0] < near[0]) near = exit;
        if (
          (!open || exit[0] < open[0]) &&
          !boxes.some((b) => holds(b, exit[1], exit[2]))
        )
          open = exit;
      }
    }
    if (!near) return { x, y };
    if (open) return { x: open[1], y: open[2] };
    x = near[1];
    y = near[2];
  }
  // Each rise ends above that box's top and y only falls, so no box holds
  // the bomb twice: this ends within one step per box.
  for (
    let box = boxes.find((b) => holds(b, x, y));
    box;
    box = boxes.find((b) => holds(b, x, y))
  )
    y = box[1] * S - 1;
  return { x, y };
}
/** Bombs below this line (subunits) fizzle. */
export const bombFloor = (map: MapId) => (MAPS[map].height + BOMB_DROP) * S;
type BombAir = Pick<Tuning, "map" | "lifts" | "lowGravity">;

export interface BombFlight {
  air: BombAir;
  gravity: number;
  floor: number;
  blocks: readonly Platform[];
}

export function flight(air: BombAir, gravity: number): BombFlight {
  return {
    air,
    gravity: Math.round((gravity * S) / 3600),
    floor: bombFloor(air.map),
    blocks: solids(air.map),
  };
}

function flightPull(
  vy: number,
  x: number,
  y: number,
  course: BombFlight,
): number {
  const cap = MAX_BOMB_SPEED * S;
  return clamp(pull(vy, field(course.air, x, y), course.gravity), -cap, cap);
}

/**
 * Gravity (or a lift beam, or the low-gravity wing), then up to four
 * contacts: bounce, friction, roll and rest.
 */
export function fly(bomb: Bomb, course: BombFlight): boolean {
  bomb.vy = flightPull(bomb.vy, bomb.x, bomb.y, course);
  let remaining = 1,
    touched = false;
  for (let i = 0; i < 4 && remaining > 0; i++) {
    const dx = Math.round(bomb.vx * remaining),
      dy = Math.round(bomb.vy * remaining);
    if (!dx && !dy) break;
    const hit = sweep(bomb.x, bomb.y, dx, dy, false, course.blocks);
    if (!hit) {
      bomb.x += dx;
      bomb.y += dy;
      break;
    }
    touched = true;
    bomb.x += Math.round(dx * hit.time) + hit.nx;
    bomb.y += Math.round(dy * hit.time) + hit.ny;
    // Every bounce keeps CONTACT.restitution of the normal speed and CONTACT.bounceFriction
    // of the tangential speed; only a floor contact can rest or roll.
    if (hit.nx) {
      bomb.vx = -Math.round(bomb.vx * CONTACT.restitution);
      bomb.vy = Math.round(bomb.vy * CONTACT.bounceFriction);
    } else if (hit.ny < 0) {
      const up = Math.round(bomb.vy * CONTACT.restitution),
        bouncing = up > CONTACT.restSpeed * S;
      bomb.vy = bouncing ? -up : 0;
      bomb.vx = Math.round(
        bomb.vx * (bouncing ? CONTACT.bounceFriction : CONTACT.rollFriction),
      );
      if (Math.abs(bomb.vx) < CONTACT.stillSpeed * S) bomb.vx = 0;
    } else {
      bomb.vy = -Math.round(bomb.vy * CONTACT.restitution);
      bomb.vx = Math.round(bomb.vx * CONTACT.bounceFriction);
    }
    remaining *= 1 - hit.time;
  }
  return touched;
}
/**
 * A cluster bomb's first contact: bomblets leave the bounce spread sideways
 * and popping up, as many as the live-bomb cap allows. Their ids follow the
 * owner's slot for this tick, so they stay unique: the parent id's slot part
 * is its owner's, which a checkpoint must show (`ownedBomb` in arena-state.ts).
 */
export function split(bomb: Bomb, tick: number, room: number): Bomb[] {
  const cap = MAX_BOMB_SPEED * S,
    base = firstBombId(tick, slotOfBomb(bomb.id)),
    spread = [0, -1, 1].slice(0, Math.max(0, Math.min(BOMBLETS, room)));
  return spread.map((side, i) => ({
    id: base + 1 + i,
    owner: bomb.owner,
    kind: "bomblet" as const,
    x: bomb.x,
    y: bomb.y,
    vx: clamp(bomb.vx + side * BOMBLET_SPREAD * S, -cap, cap),
    vy: clamp(Math.min(bomb.vy, 0) - BOMBLET_POP * S, -cap, cap),
    fuse: BOMBLET_FUSE,
  }));
}
type FlightStart = Pick<Bomb, "x" | "y" | "vx" | "vy">;

/** Walk a detached bomb and stop at the floor, the fuse or the observer's chosen point. */
function walkBomb(
  start: FlightStart,
  ticks: number,
  tuning: Tuning,
  observe: (point: Readonly<Bomb>, step: number, touched: boolean) => boolean,
): void {
  const ghost: Bomb = {
    ...start,
    id: 0,
    owner: "",
    kind: "plain",
    fuse: ticks,
  };
  const course = flight(tuning, tuning.gravity);
  for (let step = 0; step < ticks && ghost.y <= course.floor; step++) {
    const touched = fly(ghost, course);
    if (ghost.y > course.floor || observe(ghost, step, touched)) return;
  }
}

/**
 * Where a bomb will be after each of the next `ticks` flights. `contact` is
 * the index of its first touch against stone, or −1.
 */
export function bombPath(
  bomb: FlightStart,
  ticks: number,
  tuning: Tuning,
): { path: { x: number; y: number }[]; contact: number } {
  const path: { x: number; y: number }[] = [];
  let contact = -1;
  walkBomb(bomb, ticks, tuning, ({ x, y }, step, touched) => {
    if (touched && contact < 0) contact = step;
    path.push({ x, y });
    return false;
  });
  return { path, contact };
}

/** The first impact, cluster split or fuse end. A bomb that falls out has no blast. */
export function predictedBlast(
  bomb: FlightStart,
  tuning: Tuning,
  cluster: boolean,
  target?: Pick<World, "x" | "feet">,
): { x: number; y: number } | undefined {
  let point: { x: number; y: number } | undefined;
  walkBomb(bomb, FUSE_TICKS, tuning, ({ x, y }, step, touched) => {
    const fuseEnded = step === FUSE_TICKS - 1;
    const split = cluster && touched;
    const impact = target && touches(target, x, y, BOMB_RADIUS * S);
    if (!fuseEnded && !split && !impact) return false;
    point = { x, y };
    return true;
  });
  return point;
}
/** Circle against a keeper's body box. */
export function touches(
  w: Pick<World, "x" | "feet">,
  x: number,
  y: number,
  r: number,
): boolean {
  const dx = x - clamp(x, w.x - HALF, w.x + HALF),
    dy = y - clamp(y, w.feet - BODY, w.feet);
  return dx * dx + dy * dy <= r * r;
}

interface ThrowPreview {
  charge: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimX: number;
  aimY: number;
  facing: -1 | 1;
  gravity: number;
}
/**
 * Presentation preview of the throw a release would make now: the same launch
 * and pull (gravity, lift beams, the low-gravity wing), sampled every other
 * tick until it meets stone, leaves the arena or the fuse would end. Bounces
 * are not predicted. World units.
 */
export function bombArc(
  { charge, x, y, vx, vy, aimX, aimY, facing, gravity }: ThrowPreview,
  zones: BombAir,
): { x: number; y: number }[] {
  const map = zones.map;
  const v = bombLaunch(
    charge,
    Math.round(x * S),
    Math.round(y * S),
    Math.round((vx * S) / 60),
    Math.round((vy * S) / 60),
    aimX,
    aimY,
    facing,
  );
  const start = bombSpawn(x * S, y * S, map);
  let px = start.x,
    py = start.y,
    dx = v.vx,
    dy = v.vy;
  const course = flight(zones, gravity);
  const points: { x: number; y: number }[] = [];
  for (let t = 0; t < FUSE_TICKS && py <= course.floor; t++) {
    dy = flightPull(dy, px, py, course);
    const hit = sweep(px, py, dx, dy, false, course.blocks);
    if (hit) {
      points.push({ x: (px + dx * hit.time) / S, y: (py + dy * hit.time) / S });
      break;
    }
    px += dx;
    py += dy;
    if (t % 2) points.push({ x: px / S, y: py / S });
  }
  return points;
}
