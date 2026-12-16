import { S } from "../src/engine/tuning.js";
import { createRound } from "../src/engine/round.js";
import { moveUnit } from "../src/engine/motion.js";
import { type Arena } from "../src/engine/maps.js";
import { type Input, type Unit } from "../src/engine/types.js";
import { type Rect } from "../src/engine/index.js";
import { control, unitOf } from "./engine-kit.js";

export const FLOOR = 265;
export const rect = ({ x, y, w, h }: Rect): Rect => ({
  x: x * S,
  y: y * S,
  w: w * S,
  h: h * S,
});
export const arena = (...extra: Rect[]): Arena => ({
  id: 1,
  solids: [rect({ x: 0, y: FLOOR, w: 480, h: 12 }), ...extra],
  holes: [[], []],
  gates: [],
  piles: [],
  snail: { y: FLOOR * S, start: 240 * S, goals: [44 * S, 436 * S] },
  spawns: [],
  eggSpots: [[], []],
});
export const FLAT = arena();

export function unit(
  kind: Unit["kind"],
  [x, y]: readonly [number, number],
  patch: Partial<Unit> = {},
): Unit {
  const made = unitOf(createRound({ seed: 1 }), 2);
  return Object.assign(
    made,
    { kind, x: x * S, y: y * S, ground: -1, vx: 0, vy: 0, facing: 1 },
    patch,
  );
}

export function fly(
  body: Unit,
  steps: number,
  input: (index: number) => Input,
  map = FLAT,
): void {
  for (let i = 0; i < steps; i += 1) moveUnit(body, input(i), map);
}

export const RIGHT = control({ right: true }),
  LEFT = control({ left: true });

// --- Flight ---------------------------------------------------------------------------------------------------------

export const PRESS = control({ pressed: true, held: true });
export const HIGH = 2000;
/** A Warrior in open air, far above the floor. */
export const airborne = (patch: Partial<Unit> = {}): Unit =>
  unit("warrior", [100, HIGH], patch);
export const DEEP = arena(rect({ x: 0, y: 5000, w: 480, h: 10 }));
