import { arenaOf, wrapDelta, type Arena } from "./maps.js";
import { NEUTRAL } from "./motion.js";
import {
  JUMP_NONE,
  LAUNCH_SLACK,
  edgeInput,
  route,
  walkWay,
  workerNav,
  type WorkerNav,
} from "./nav.js";
import { goalDir } from "./snail.js";
import { S, SNAIL_HALF, WORKER_HEIGHT } from "./tuning.js";
import type { BotMind, Input, Round, Unit } from "./types.js";
import { sign, go, enemiesOf } from "./bot-targets.js";

/** The hop that touches what a Worker standing on its goal platform came for, or -1 when walking there is enough. */
function spotMove(
  state: Round,
  nav: WorkerNav,
  unit: Unit,
  mind: BotMind,
): number {
  const spots =
    mind.goal === "bank" && unit.carrying
      ? nav.holes[unit.team === 0 ? 0 : 1][mind.target]
      : mind.goal === "gather" && !unit.carrying
        ? nav.piles[mind.target]
        : undefined;
  if (mind.goal === "gather" && (state.piles[mind.target] ?? 0) <= 0) return -1;
  return (
    spots?.find((spot) => spot.node === mind.node && spot.x === mind.tx)
      ?.edge ?? -1
  );
}

function followEdge(
  nav: WorkerNav,
  unit: Unit,
  mind: BotMind,
): Input | undefined {
  const edge = nav.edges[mind.edge];
  if (edge) {
    const landed = unit.ground >= 0 && unit.ground !== edge.from;
    // Back on the launch ledge after the take-off (a walk-off needs a few steps to reach its end): the move failed.
    const failed =
      mind.edgeStep > (edge.jump === JUMP_NONE ? 40 : 3) &&
      unit.ground === edge.from;
    if (landed || failed || mind.edgeStep > 160 || unit.stun > 0) {
      mind.edge = -1;
      mind.edgeStep = 0;
    } else {
      mind.edgeStep += 1;
      return edgeInput(edge, unit, mind.edgeStep - 1);
    }
  }
}

function startHop(
  {
    state,
    unit,
    mind,
    arena,
    nav,
  }: { state: Round; unit: Unit; mind: BotMind; arena: Arena; nav: WorkerNav },
  toward: (x: number) => number,
): Input | undefined {
  // On the way: the next hop toward the goal platform. There: the hop that touches the hole or pile, if it takes one.
  const hop =
    nav.edges[
      mind.node >= 0 && unit.ground !== mind.node
        ? route(nav, arena, unit.ground, unit.x, mind.node, unit.speed)[0]
        : spotMove(state, nav, unit, mind)
    ];
  if (hop) {
    const dx = toward(hop.x);
    if (unit.vx === 0 && Math.abs(dx) <= LAUNCH_SLACK - 100) {
      mind.edge = nav.edges.indexOf(hop);
      mind.edgeStep = 1;
      return edgeInput(hop, unit, 0);
    }
    // A Worker stops dead when it lets go, so it walks until it is on the mark.
    return go(Math.abs(dx) > LAUNCH_SLACK - 100 ? sign(dx) : 0);
  }
}

function walkToTarget(
  state: Round,
  unit: Unit,
  mind: BotMind,
  arena: Arena,
  toTarget: number,
) {
  const dir = Math.abs(toTarget) > 2 * S ? sign(toTarget) : 0;
  // The snail mounts whoever stands in it and eats whoever meets its head: hop over it unless it is the plan.
  const ahead = wrapDelta(state.snail.x, unit.x) * dir;
  const rider = state.units[state.snail.rider];
  const over =
    dir !== 0 &&
    mind.goal !== "ride" &&
    mind.goal !== "stall" &&
    rider?.team !== unit.team &&
    unit.y === arena.snail.y &&
    ahead > 0 &&
    ahead < SNAIL_HALF + 12 * S;
  // An enemy in the way would bump: hop over it too.
  const blocked =
    dir !== 0 &&
    enemiesOf(state, unit).some((enemy) => {
      const gap = wrapDelta(enemy.x, unit.x) * dir;
      return (
        enemy.invuln === 0 &&
        !enemy.riding &&
        gap > 0 &&
        gap < 14 * S &&
        Math.abs(enemy.y - unit.y) < WORKER_HEIGHT
      );
    });
  return go(dir, over || blocked);
}

export function steerWorker(state: Round, unit: Unit, mind: BotMind): Input {
  if (unit.eaten || unit.deposit >= 0) return NEUTRAL;
  const arena = arenaOf(state.mapId);
  // On its own platform a Worker walks round a block that stands in the short way.
  const toward = (x: number): number =>
    (unit.ground >= 0 ? walkWay(arena, unit.ground, unit.x, x) : undefined) ??
    wrapDelta(x, unit.x);
  const toTarget =
    mind.node === unit.ground ? toward(mind.tx) : wrapDelta(mind.tx, unit.x);
  if (unit.riding) {
    // The snail crawls only while its rider holds toward the goal. Mounted by accident on the way somewhere else:
    // hop off the way it was going.
    if (mind.goal === "ride") return go(goalDir(unit.team));
    return go(sign(toTarget), state.snail.victim < 0);
  }
  if (unit.gate >= 0 && mind.goal === "gate") return NEUTRAL;
  const nav = workerNav(state.mapId, unit.speed);

  const moving = followEdge(nav, unit, mind);
  if (moving) return moving;
  // In the air without a move to fly: drift toward the target, holding the button so a hop stays a full one.
  if (unit.ground < 0) return go(sign(toTarget), false, true);
  if (mind.goal === "flee") {
    const threat = state.units[mind.target]!;
    const close = Math.abs(wrapDelta(threat.x, unit.x)) < 18 * S;
    return go(sign(toTarget), close);
  }

  return (
    startHop({ state, unit, mind, arena, nav }, toward) ??
    walkToTarget(state, unit, mind, arena, toTarget)
  );
}
