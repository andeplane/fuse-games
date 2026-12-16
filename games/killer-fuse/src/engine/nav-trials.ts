import { WIDTH, type Arena, type Point } from "./maps.js";
import { moveUnit } from "./motion.js";
import {
  HOLE_HALF,
  PILE_HALF,
  PILE_HEIGHT,
  S,
  WORKER_HALF,
  WORKER_HEIGHT,
} from "./tuning.js";
import type { Input, Unit } from "./types.js";
import { newUnit, unitTouches } from "./units.js";

export const JUMP_NONE = 0,
  JUMP_SHORT = 1,
  JUMP_FULL = 2;
export interface Edge {
  from: number;
  to: number;
  /** Launch point on `from`, subpixels. */
  x: number;
  jump: number;
  /** Direction held from the launch, and from the top of the arc on. */
  first: -1 | 0 | 1;
  second: -1 | 0 | 1;
  /** Steps from a standing launch to the landing. */
  cost: number;
  /** Where on `to` it lands, subpixels. */
  lx: number;
}
/** Steps a short jump holds the button. */
const SHORT_HOLD = 6;
/** Steps before a move may change to its second direction. */
const TURN_AFTER = 6;
const TRIAL_STEPS = 170;
export const SAMPLE = 4 * S;
/** A launch must also work from this far either side: the pilot stops within it. */
export const LAUNCH_SLACK = Math.trunc((S * 6) / 5);
const DIRS = [-1, 0, 1] as const;
const LAUNCH_INPUTS = [JUMP_NONE, JUMP_SHORT, JUMP_FULL].flatMap((jump) =>
  DIRS.flatMap((first) => DIRS.map((second) => ({ jump, first, second }))),
);

/** The controls that fly `edge`, `k` steps after its launch. The trials and the pilot share this function. */
export function edgeInput(edge: Edge, unit: Unit, k: number): Input {
  const turned = unit.ground < 0 && unit.vy >= 0 && k >= TURN_AFTER;
  const dir = turned ? edge.second : edge.first;
  return {
    left: dir < 0,
    right: dir > 0,
    down: false,
    held:
      edge.jump === JUMP_FULL || (edge.jump === JUMP_SHORT && k < SHORT_HOLD),
    pressed: k === 0 && edge.jump !== JUMP_NONE,
    attack: false,
  };
}

function trialUnit(
  arena: Arena,
  from: number,
  x: number,
  speed: boolean,
): Unit {
  const unit = newUnit(2, "worker", x, arena.solids[from]!.y, from);
  unit.speed = speed;
  return unit;
}

/** A feet-anchored box a Worker wants to touch: a hive hole or a berry pile. */
export interface Box {
  x: number;
  y: number;
  half: number;
  height: number;
}
export const holeBox = (hole: Point): Box => ({
  x: hole.x,
  y: hole.y + HOLE_HALF,
  half: HOLE_HALF,
  height: 2 * HOLE_HALF,
});
export const pileBox = (pile: Point): Box => ({
  x: pile.x,
  y: pile.y,
  half: PILE_HALF,
  height: PILE_HEIGHT,
});

interface Flight {
  /** The platform landed on (the launch platform again after a hop on the spot) and after how many steps. */
  to: number;
  cost: number;
  /** Where it landed. */
  x: number;
  /** Per box, the step on which the Worker first touched it, or -1. */
  touched: number[];
}

/** Flies one move; undefined when it never leaves its platform or never lands. */
export function fly(
  arena: Arena,
  edge: Edge,
  x: number,
  speed: boolean,
  boxes: readonly Box[],
): Flight | undefined {
  const unit = trialUnit(arena, edge.from, x, speed);
  const touched = boxes.map(() => -1);
  let left = false;
  for (let k = 0; k < TRIAL_STEPS; k += 1) {
    moveUnit(unit, edgeInput(edge, unit, k), arena);
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i]!;
      if (
        touched[i]! < 0 &&
        unitTouches(unit, box.x, box.y, box.half, box.height)
      )
        touched[i] = k + 1;
    }
    if (unit.ground < 0) left = true;
    else if (unit.ground !== edge.from || left)
      return { to: unit.ground, cost: k + 1, x: unit.x, touched };
  }
  return undefined;
}

/** Latest first contact across the centre and both slack launches, or -1 if any misses. */
export function touchCost(
  box: number,
  centre: Flight,
  left: Flight,
  right: Flight,
): number {
  const a = centre.touched[box]!;
  const b = left.touched[box]!;
  const c = right.touched[box]!;
  return Math.min(a, b, c) < 0 ? -1 : Math.max(a, b, c);
}

/** Moves that brush a box in flight, with the step of the touch. */
export interface Brush {
  box: number;
  edge: Edge;
  cost: number;
}

interface Trials {
  arena: Arena;
  speed: boolean;
  boxes: readonly Box[];
  routes: Edge[];
  brushes: Brush[];
}

function trialEdge(
  { arena, speed, boxes, routes, brushes }: Trials,
  edge: Edge,
) {
  const { x, from } = edge;
  const centre = fly(arena, edge, x, speed, boxes);
  if (!centre) return;
  edge.to = centre.to;
  edge.cost = centre.cost;
  edge.lx = centre.x;
  const crossesPlatforms = centre.to !== from;
  const targets = centre.touched.some((step) => step >= 0) ? boxes : [];
  if (!crossesPlatforms && targets.length === 0) return;
  // Contacts only observe the flight, so the same slack trials also check landings.
  const left = fly(arena, edge, x - LAUNCH_SLACK, speed, targets);
  if (!left) return;
  const right = fly(arena, edge, x + LAUNCH_SLACK, speed, targets);
  if (!right) return;
  targets.forEach((_, box) => {
    const cost = touchCost(box, centre, left, right);
    if (cost >= 0) brushes.push({ box, edge, cost });
  });
  if (crossesPlatforms && left.to === centre.to && right.to === centre.to)
    routes.push(edge);
}

function trialPlatform(trials: Trials, from: number) {
  const { arena } = trials;
  const solid = arena.solids[from]!;
  const lo = solid.x + 2 * S,
    hi = solid.x + solid.w - 2 * S;
  // Nothing can stand on a platform that reaches the top of the screen or is thinner than a Worker's feet.
  if (solid.y < WORKER_HEIGHT || hi < lo) return;
  for (let x = lo; x <= hi; x += SAMPLE) {
    if (!standable(arena, x, solid.y)) continue;
    for (const input of LAUNCH_INPUTS) {
      // A walk-off needs a direction, and only makes sense from near the end it walks toward.
      if (input.jump === JUMP_NONE && !walksOff(input.first, x, lo, hi))
        continue;
      const edge: Edge = { from, to: -1, x, ...input, cost: 0, lx: x };

      trialEdge(trials, edge);
    }
  }
}

export function trialMoves(
  arena: Arena,
  speed: boolean,
  boxes: readonly Box[],
): {
  routes: Edge[];
  brushes: Brush[];
} {
  const routes: Edge[] = [];
  const brushes: Brush[] = [];

  const trials = { arena, speed, boxes, routes, brushes };
  for (let from = 0; from < arena.solids.length; from++)
    trialPlatform(trials, from);
  return { routes, brushes };
}

function walksOff(
  direction: Edge["first"],
  x: number,
  lo: number,
  hi: number,
): boolean {
  return (
    (direction < 0 && x <= lo + SAMPLE) || (direction > 0 && x >= hi - SAMPLE)
  );
}

/** Whether a Worker standing with its feet at (x, y) is clear of every platform. */
export function standable(arena: Arena, x: number, y: number): boolean {
  return !arena.solids.some((solid) =>
    [0, -WIDTH, WIDTH].some(
      (shift) =>
        x + WORKER_HALF > solid.x + shift &&
        x - WORKER_HALF < solid.x + shift + solid.w &&
        y > solid.y &&
        y - WORKER_HEIGHT < solid.y + solid.h,
    ),
  );
}
