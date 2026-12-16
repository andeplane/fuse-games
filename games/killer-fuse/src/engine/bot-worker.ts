import { gateOpenTo } from "./gates.js";
import { arenaOf, wrapDelta, wrapX, type Arena } from "./maps.js";
import {
  UNREACHABLE,
  route,
  walkWay,
  platformAt,
  platformBelow,
  standable,
  workerNav,
  type Spot,
  type WorkerNav,
} from "./nav.js";
import { chance } from "./rng.js";
import { goalDir } from "./snail.js";
import { MOUTH_REACH, RUN_SPEED, S, SNAIL_HALF } from "./tuning.js";
import type { BotMind, Round, Unit } from "./types.js";
import { isMilitary } from "./units.js";
import { enemiesOf, nearest } from "./bot-targets.js";
import type { LevelRules } from "./bot.js";

/** How far the snail is along toward `team`'s goal, in thousandths of the way from its start; negative on the other side. */
function snailProgress(state: Round, team: number): number {
  const track = arenaOf(state.mapId).snail;
  return Math.trunc(
    ((state.snail.x - track.start) * goalDir(team) * 1000) /
      Math.abs(track.goals[team === 0 ? 0 : 1] - track.start),
  );
}

/**
 * Steps a Worker needs from where it is to a point on platform `node`: the walk there on its own platform, or the
 * route by the nav graph and a walk the length of the gap for what lies beyond the landing.
 */
function travel(state: Round, unit: Unit, node: number, x: number): number {
  const arena = arenaOf(state.mapId);
  const from =
    unit.ground >= 0 ? unit.ground : platformBelow(arena, unit.x, unit.y);
  if (from < 0 || node < 0) return UNREACHABLE;
  if (from === node) {
    const way = walkWay(arena, node, unit.x, x);
    return way === undefined
      ? UNREACHABLE
      : Math.trunc(Math.abs(way) / RUN_SPEED);
  }
  const nav = workerNav(state.mapId, unit.speed);
  const [, cost] = route(nav, arena, from, unit.x, node, unit.speed);
  return cost + Math.trunc(Math.abs(wrapDelta(x, unit.x)) / RUN_SPEED);
}

function aimWorker(
  mind: BotMind,
  goal: BotMind["goal"],
  target: number,
  node: number,
  x: number,
): void {
  mind.goal = goal;
  mind.target = target;
  mind.node = node;
  mind.tx = wrapX(x);
}

/** The usable gate of `kind` that is quickest to reach, or -1. */
function bestGate(state: Round, unit: Unit, kind: "warrior" | "speed"): number {
  const arena = arenaOf(state.mapId);
  let best = -1,
    bestCost = UNREACHABLE;
  arena.gates.forEach((gate, index) => {
    if (gate.kind !== kind || !gateOpenTo(state, index, unit)) return;
    const cost = travel(state, unit, platformAt(arena, gate.x, gate.y), gate.x);
    if (cost < bestCost) {
      best = index;
      bestCost = cost;
    }
  });
  return best;
}

function mouthX(state: Round, team: number): number {
  return (
    state.snail.x + goalDir(team) * (SNAIL_HALF + Math.trunc(MOUTH_REACH / 2))
  );
}

/** The place among `spots` this Worker reaches soonest, with the steps it takes; undefined when there is none. */
function quickest(
  state: Round,
  unit: Unit,
  spots: readonly Spot[],
): [Spot | undefined, number] {
  let best: Spot | undefined,
    bestCost = 2 * UNREACHABLE;
  for (const spot of spots) {
    const cost = travel(state, unit, spot.node, spot.x) + spot.cost;
    if (cost < bestCost) {
      best = spot;
      bestCost = cost;
    }
  }
  return [best, bestCost];
}

/** Nothing to do: wait at the spawn point. */
function goHome(arena: Arena, unit: Unit, mind: BotMind): void {
  const spawn = arena.spawns[unit.slot]!;
  aimWorker(mind, "idle", -1, platformAt(arena, spawn.x, spawn.y), spawn.x);
}

interface WorkerPlan {
  state: Round;
  unit: Unit;
  mind: BotMind;
  level: LevelRules;
  arena: Arena;
  nav: WorkerNav;
  floor: number;
  smart: boolean;
}

function deliver({ state, unit, mind, level, arena, nav, smart }: WorkerPlan) {
  // The enemy hive is filling and the team has no Warrior to stop it: this berry buys one.
  const muster =
    state.holes[1 - unit.team]!.filter(Boolean).length >= level.muster &&
    !state.units.some(
      (mate) =>
        mate.team === unit.team && mate.kind === "warrior" && !mate.dead,
    );
  const warriorGate =
    (mind.soldier || muster) && smart ? bestGate(state, unit, "warrior") : -1;
  const speedGate =
    mind.rider && smart && !unit.speed ? bestGate(state, unit, "speed") : -1;
  const gate = warriorGate >= 0 ? warriorGate : speedGate;
  if (gate >= 0) {
    const at = arena.gates[gate]!;
    aimWorker(mind, "gate", gate, platformAt(arena, at.x, at.y), at.x);
    return;
  }
  // The empty hole that is quickest to touch, from wherever it can be touched.
  let hole = -1,
    from: Spot | undefined,
    holeCost = 2 * UNREACHABLE;
  nav.holes[unit.team === 0 ? 0 : 1].forEach((spots, index) => {
    if (state.holes[unit.team]![index]) return;
    const [spot, cost] = quickest(state, unit, spots);
    if (spot && cost < UNREACHABLE && cost < holeCost) {
      hole = index;
      from = spot;
      holeCost = cost;
    }
  });
  if (from) aimWorker(mind, "bank", hole, from.node, from.x);
  else goHome(arena, unit, mind);
}

function stallRider({ state, unit, mind, floor }: WorkerPlan, rider: Unit) {
  // The free Worker nearest the snail's mouth walks into it to stall the ride.
  const mouth = mouthX(state, rider.team);
  const mates = state.units.filter(
    (mate) =>
      !mate.dead &&
      mate.team === unit.team &&
      mate.kind === "worker" &&
      !mate.carrying,
  );
  let closest = unit,
    closestCost = travel(state, unit, floor, mouth);
  for (const mate of mates) {
    const cost = travel(state, mate, floor, mouth);
    if (cost < closestCost) {
      closest = mate;
      closestCost = cost;
    }
  }
  if (closest === unit) {
    aimWorker(mind, "stall", rider.slot, floor, mouth);

    return true;
  }
  return false;
}

function contestRide(
  { state, unit, level, floor, smart }: WorkerPlan,
  rider: Unit | undefined,
) {
  if (
    !smart ||
    level.contest <= 0 ||
    unit.mountWait !== 0 ||
    snailProgress(state, 1 - unit.team) < level.contest
  )
    return false;
  const others = state.units.filter(
    (mate) =>
      mate !== unit &&
      !mate.dead &&
      mate.team === unit.team &&
      mate.kind === "worker" &&
      !mate.carrying &&
      mate.mountWait === 0,
  );
  const mine = travel(state, unit, floor, state.snail.x);

  return (
    rider === unit ||
    others.every((mate) => travel(state, mate, floor, state.snail.x) >= mine)
  );
}

function gather(
  { state, unit, mind, nav, floor, arena }: WorkerPlan,
  snailFree: boolean,
) {
  let best = -1,
    bestCost = UNREACHABLE,
    bestNode = -1,
    bestX = 0;
  nav.piles.forEach((spots, index) => {
    if (state.piles[index]! <= 0) return;
    const [spot, cost] = quickest(state, unit, spots);
    if (spot && cost < bestCost) {
      best = index;
      bestCost = cost;
      bestNode = spot.node;
      bestX = spot.x;
    }
  });
  for (const berry of state.loose) {
    // One that came to rest where no Worker fits (under a low block) is left alone.
    if (!berry.resting || !standable(arena, berry.x, berry.y)) continue;
    const node = platformAt(arena, berry.x, berry.y);
    const cost = travel(state, unit, node, berry.x);
    if (cost < bestCost) {
      best = arena.piles.length;
      bestCost = cost;
      bestNode = node;
      bestX = berry.x;
    }
  }
  if (best >= 0) aimWorker(mind, "gather", best, bestNode, bestX);
  else if (snailFree) aimWorker(mind, "ride", -1, floor, state.snail.x);
  else goHome(arena, unit, mind);
}

function avoidThreat(
  state: Round,
  unit: Unit,
  mind: BotMind,
  level: LevelRules,
  smart: boolean,
) {
  const threat = nearest(
    unit,
    enemiesOf(state, unit).filter(
      (enemy) =>
        isMilitary(enemy) &&
        Math.abs(wrapDelta(enemy.x, unit.x)) < level.flee * S &&
        Math.abs(enemy.y - unit.y) < level.flee * S,
    ),
  );
  if (threat && smart && unit.invuln === 0) {
    const away = wrapDelta(unit.x, threat.x) >= 0 ? 1 : -1;
    aimWorker(mind, "flee", threat.slot, -1, unit.x + away * 40 * S);

    return true;
  }
  return false;
}

export function decideWorker(
  state: Round,
  unit: Unit,
  mind: BotMind,
  level: LevelRules,
): void {
  const arena = arenaOf(state.mapId);
  const nav = workerNav(state.mapId, unit.speed);
  if (unit.eaten || unit.gate >= 0 || unit.deposit >= 0) return;
  if (unit.riding && mind.goal === "ride") return;
  const smart = chance(state, level.smart);

  if (avoidThreat(state, unit, mind, level, smart)) return;
  const floor = platformAt(arena, state.snail.x, arena.snail.y);

  const plan = { state, unit, mind, level, arena, nav, floor, smart };
  if (unit.carrying) return deliver(plan);
  chooseRoute(plan);
}
function chooseRoute(plan: WorkerPlan) {
  const { state, unit, smart, mind, floor } = plan;
  const rider = state.units[state.snail.rider];
  if (rider && rider.team !== unit.team && smart && stallRider(plan, rider))
    return;
  const snailFree = !rider || rider === unit;
  if (
    snailFree &&
    (contestRide(plan, rider) || (mind.rider && unit.mountWait === 0))
  ) {
    aimWorker(mind, "ride", -1, floor, state.snail.x);
    return;
  }
  gather(plan, snailFree);
}
