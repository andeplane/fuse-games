import { type BarrierState } from "./gadgets.js";
import { isInput } from "./input.js";
import { RANDOM_INDEX, isSeed, mapOf, type MapDef, type Pt } from "./maps.js";
import { SUB } from "./math.js";
import {
  PHASES,
  fits,
  several,
  type Ball,
  type Bubble,
  type Rider,
  type World,
} from "./world.js";
import { consistent } from "./world-checks.js";
import {
  VERSION,
  RIDER_FIELDS,
  BUBBLE_FIELDS,
  BALL_FIELDS,
  WORLD_FIELDS,
  PACE_FIELDS,
  int,
  side,
  flag,
  tuple,
  counter,
  indexOf,
  mapAt,
  worldFields,
  type WorldFields,
} from "./checkpoint-layout.js";

import * as T from "./tuning.js";
/**
 * The world as checkpoint fields: flat tuples of integers (and the rider ids) that MessagePack carries, and a
 * decoder that checks every one against the bounds and the consistency the simulation keeps. `decodeWorld` returns
 * a whole new world or nothing; it never changes what it was given and never returns a half-checked one.
 */

/** A rider's id: the member or bot id the room seats, as an opaque short string. */
export const riderId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 64;

/** Where a body of `radius` may be: anywhere on an axis that wraps, clear of the edge on one that does not. */
const inField = ({ x, y }: Pt, radius: number, map: MapDef): boolean =>
  (map.wrapX
    ? int(x, 0, map.w * SUB - 1)
    : int(x, radius, map.w * SUB - radius)) &&
  (map.wrapY
    ? int(y, 0, map.h * SUB - 1)
    : int(y, radius, map.h * SUB - radius));

const encodeRider = (r: Rider): unknown[] => [
  r.id,
  r.x,
  r.y,
  r.vx,
  r.vy,
  r.facing,
  r.grounded ? 1 : 0,
  r.prev,
  r.slide,
  r.zapped ? 1 : 0,
  r.jumps,
  r.pops,
  r.goals,
  r.ownGoals,
];
const encodeBubble = (b: Bubble): unknown[] => [
  b.active ? 1 : 0,
  b.x,
  b.y,
  b.hard ? 1 : 0,
  b.seq,
];

export function encodeWorld(world: World): unknown[] {
  const { ball } = world;
  return [
    VERSION,
    indexOf(world.mapId),
    world.step,
    PHASES.indexOf(world.phase),
    world.phaseSteps,
    world.score[0],
    world.score[1],
    world.lastScorer,
    world.suddenDeath ? 1 : 0,
    world.riders.map(encodeRider),
    world.bubbles.map(encodeBubble),
    [
      ball.x,
      ball.y,
      ball.vx,
      ball.vy,
      ball.live ? 1 : 0,
      ball.bounces,
      ball.touch,
    ],
    [world.speed, world.budget, world.linger, world.freeze],
    world.barriers.map((barrier) => [barrier.left, barrier.timer]),
    world.seed,
    world.clock,
  ];
}

function riderMotion(
  {
    x,
    y,
    vx,
    vy,
    facing,
    grounded,
  }: Record<"x" | "y" | "vx" | "vy" | "facing" | "grounded", unknown>,
  map: MapDef,
) {
  if (
    !int(x, 0, map.w * SUB - 1) ||
    !int(y, 0, map.h * SUB - 1) ||
    !inField({ x, y }, T.RIDER_R, map) ||
    !int(vx, -T.MAX_VX, T.MAX_VX) ||
    !int(vy, -T.MAX_RISE, T.MAX_FALL) ||
    (facing !== 1 && facing !== -1) ||
    !flag(grounded)
  )
    return;
  return { x, y, vx, vy, facing, grounded: grounded === 1 } as const;
}
function decodeRider(
  raw: unknown,
  index: number,
  map: MapDef,
): Rider | undefined {
  if (!tuple(raw, RIDER_FIELDS)) return;

  const [
    id,
    x,
    y,
    vx,
    vy,
    facing,
    grounded,
    prev,
    slide,
    zapped,
    jumps,
    pops,
    goals,
    ownGoals,
  ] = raw;
  const motion = riderMotion({ x, y, vx, vy, facing, grounded }, map);
  if (
    !motion ||
    !riderId(id) ||
    !isInput(prev) ||
    !int(slide, 0, T.SLIDE_STEPS) ||
    !flag(zapped) ||
    !counter(jumps) ||
    !counter(pops) ||
    !int(goals, 0, T.TARGET) ||
    !int(ownGoals, 0, T.TARGET)
  )
    return;
  return {
    id,
    index,
    slot: index % 2 === 0 ? 0 : 1,
    ...motion,
    prev,
    slide,
    zapped: zapped === 1,
    jumps,
    pops,
    goals,
    ownGoals,
  };
}

function decodeBubble(raw: unknown, map: MapDef): Bubble | undefined {
  if (!tuple(raw, BUBBLE_FIELDS)) return;
  const [active, x, y, hard, seq] = raw;
  if (
    !flag(active) ||
    !int(x, 0, map.w * SUB - 1) ||
    !int(y, 0, map.h * SUB - 1) ||
    !flag(hard) ||
    !counter(seq) ||
    (hard === 1 && active === 0)
  )
    return;
  return { active: active === 1, x, y, hard: hard === 1, seq };
}

function decodeBall(
  raw: unknown,
  map: MapDef,
  riders: number,
): Ball | undefined {
  if (!tuple(raw, BALL_FIELDS)) return;
  const [x, y, vx, vy, live, bounces, touch] = raw;
  if (
    !int(x, 0, map.w * SUB - 1) ||
    !int(y, 0, map.h * SUB - 1) ||
    !inField({ x, y }, T.BALL_R, map) ||
    !int(vx, -T.BALL_MAX, T.BALL_MAX) ||
    !int(vy, -T.BALL_MAX, T.BALL_MAX) ||
    !flag(live) ||
    !counter(bounces) ||
    !int(touch, -1, riders - 1)
  )
    return;
  return {
    x,
    y,
    vx,
    vy,
    live: live === 1,
    bounces,
    touch,
  };
}

/** One state per barrier of the map, in the map's order, each inside what its kind allows. */
function decodeBarriers(raw: unknown, map: MapDef): BarrierState[] | undefined {
  if (!tuple(raw, map.barriers.length)) return;
  const states: BarrierState[] = [];
  for (let i = 0; i < map.barriers.length; i++) {
    const barrier = map.barriers[i]!,
      each = raw[i];
    if (!tuple(each, 2)) return;
    const [left, timer] = each;
    if (
      !int(left, 0, barrier.kind === "field" ? barrier.hits : 0) ||
      !int(
        timer,
        0,
        barrier.kind === "field" ? T.FIELD_COOL_STEPS : T.GATE_OPEN_STEPS,
      )
    )
      return;
    // A field that has never been struck is not cooling off.
    if (barrier.kind === "field" && left === barrier.hits && timer !== 0)
      return;
    states.push({ left, timer });
  }
  return states;
}

function timeline({
  version,
  mapIndex,
  step,
  phaseIndex,
  phaseSteps,
  seed,
  clock,
}: WorldFields) {
  if (
    version !== VERSION ||
    // Only a rolled level has a seed; any unsigned 32-bit integer is one.
    !isSeed(seed) ||
    (mapIndex !== RANDOM_INDEX && seed !== 0) ||
    !int(step, 0, T.MAX_STEP) ||
    // The movers' clock runs only while a point is in motion, so never ahead of the steps there have been.
    !int(clock, 0, step) ||
    (PHASES[phaseIndex as number] === "countdown" && clock !== 0) ||
    !int(phaseIndex, 0, PHASES.length - 1) ||
    !int(phaseSteps, 0, T.MAX_STEP)
  )
    return;
  const phase = PHASES[phaseIndex];
  if (!phase) return;
  return { seed, step, clock, phase, phaseSteps };
}
function readScore({ score0, score1, lastScorer, suddenDeath }: WorldFields) {
  if (
    !int(score0, 0, T.TARGET) ||
    !int(score1, 0, T.TARGET) ||
    !side(lastScorer) ||
    !flag(suddenDeath)
  )
    return;
  return {
    score: [score0, score1] as [number, number],
    lastScorer,
    suddenDeath: suddenDeath === 1,
  };
}
function readPace(rawPace: unknown) {
  if (!tuple(rawPace, PACE_FIELDS)) return;
  const [speed, budget, linger, freeze] = rawPace;
  if (
    !int(speed, 0, T.SPEED_FULL) ||
    !int(budget, 0, T.SPEED_FULL - 1) ||
    !int(linger, 0, T.SLOW_HOLD_TICKS) ||
    !int(freeze, 0, T.GOAL_FREEZE_STEPS)
  )
    return;
  return { speed, budget, linger, freeze };
}
function readPlayers(rawRiders: unknown, rawBubbles: unknown, map: MapDef) {
  // As many riders as the arena has marks for at most, and a bubble for each.
  if (
    !Array.isArray(rawRiders) ||
    !fits(map, rawRiders.length) ||
    !tuple(rawBubbles, rawRiders.length)
  )
    return;
  const riders: Rider[] = [],
    bubbles: Bubble[] = [];
  for (let index = 0; index < rawRiders.length; index++) {
    const rider = decodeRider(rawRiders[index], index, map),
      bubble = decodeBubble(rawBubbles[index], map);
    if (!rider || !bubble) return;
    riders.push(rider);
    bubbles.push(bubble);
  }
  return { riders, bubbles };
}
export function decodeWorld(raw: unknown): World | undefined {
  if (!tuple(raw, WORLD_FIELDS)) return;

  const fields = worldFields(raw);
  const { mapIndex, rawRiders, rawBubbles, rawBall, rawPace, rawBarriers } =
    fields;
  const time = timeline(fields);
  if (!time) return;
  const points = readScore(fields),
    pace = readPace(rawPace),
    mapId = mapAt(mapIndex);
  if (!points || !pace || !mapId) return;
  const map = mapOf(mapId, time.seed);
  const players = readPlayers(rawRiders, rawBubbles, map);
  if (!players) return;
  const { riders, bubbles } = players;
  const ball = decodeBall(rawBall, map, riders.length),
    barriers = decodeBarriers(rawBarriers, map);
  if (!ball || !barriers) return;
  const world: World = {
    mapId,
    ...time,
    ...points,
    ...pace,
    riders: several(riders),
    bubbles: several(bubbles),
    ball,
    barriers,
  };
  return consistent(world) ? world : undefined;
}
