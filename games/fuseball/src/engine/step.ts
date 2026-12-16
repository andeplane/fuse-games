import { inShape, settle } from "./collide.js";
import { isInput } from "./input.js";
import { clamp } from "./math.js";
import { arenaOf, boxesAt } from "./maps.js";
import { resetPoint, type Slot, type World } from "./world.js";
import { advanceRiders, soften } from "./rider-step.js";
import { moveBall } from "./ball-step.js";

import * as T from "./tuning.js";
export { slowed, stepsPerTick, paceTick } from "./pace.js";
function remember({ riders }: World, bits: readonly number[]) {
  for (const rider of riders) rider.prev = bits[rider.index]!;
}
function waiting(world: World, bits: readonly number[]) {
  if (world.phase === "countdown") {
    // Everything waits on its mark; only what is held is remembered, so a press made here is not one later.
    remember(world, bits);
    if (--world.phaseSteps === 0) world.phase = "play";
    return true;
  }
  if (world.freeze > 0) {
    // The freeze after a goal: nothing moves, and what is held is remembered as in a countdown.
    remember(world, bits);
    soften(world, bits);
    if (--world.freeze === 0) world.speed = T.ZAP_SPEED;
    return true;
  }
  if (world.phase === "zap" && --world.phaseSteps === 0) {
    // The celebration is over: the match too if that was the winning point, otherwise back to the marks.
    if (winnerOf(world) >= 0) {
      world.phase = "over";
      world.speed = T.SPEED_FULL;
      world.budget = 0;
    } else resetPoint(world);
    return true;
  }

  return false;
}
/**
 * One micro-step of the arena (120 a second): a pure function of the world and the bits each rider holds. Every
 * rider acts on the world as it stood before the step and what they do to the ball is summed, so in a duel the order
 * they are stored in decides nothing. With more riders, those in contact are pushed apart pair by pair in the
 * riders' order, which every device shares.
 */
export function stepWorld(
  world: World,
  inputs: ReadonlyMap<string, number>,
): void {
  if (world.phase === "over" || world.step >= T.MAX_STEP) return;
  world.step++;
  const map = arenaOf(world),
    { riders } = world;
  const bits = riders.map((rider) => {
    const held = inputs.get(rider.id);
    return !rider.zapped && isInput(held) ? held : 0;
  });
  if (waiting(world, bits)) return;
  // Something moves this step, so the movers do too.
  world.clock++;
  const boxes = boxesAt(map, world.clock);
  advanceRiders(world, bits, map, boxes);
  if (world.ball.live) moveBall(world, boxes, map);

  for (const rider of world.riders) {
    settle(rider, T.RIDER_R, map);
    rider.vx = clamp(rider.vx, -T.MAX_VX, T.MAX_VX);
    rider.vy = clamp(rider.vy, -T.MAX_RISE, T.MAX_FALL);
  }
  settle(world.ball, T.BALL_R, map);
  world.ball.vx = clamp(world.ball.vx, -T.BALL_MAX, T.BALL_MAX);
  world.ball.vy = clamp(world.ball.vy, -T.BALL_MAX, T.BALL_MAX);
  remember(world, bits);

  if (world.phase === "play") {
    const goal = map.goals.find((each) =>
      inShape(world.ball.x, world.ball.y, each, map),
    );
    if (goal) score(world, goal.team);
  }
}

/**
 * The ball is in `team`'s goal: a point for that side whoever sent it, and every rider of the other side is zapped.
 * It is an own goal when a rider of the other side (or their bubble) was the last to send the ball, and theirs to
 * answer for; otherwise the goal is the scoring side's rider who sent it, or its first rider's when nobody did.
 */
function score(world: World, team: Slot): void {
  const ball = world.ball,
    last = world.riders[ball.touch];
  world.score[team]++;
  world.lastScorer = team;
  if (last && last.slot !== team) last.ownGoals++;
  else (last ?? world.riders[team]!).goals++;
  for (const rider of world.riders) {
    if (rider.slot === team) continue;
    rider.zapped = true;
    rider.vx = 0;
    rider.vy = 0;
    rider.slide = 0;
  }
  ball.live = false;
  ball.vx = 0;
  ball.vy = 0;
  world.phase = "zap";
  world.phaseSteps = T.ZAP_STEPS;
  world.speed = 0;
  world.budget = 0;
  world.linger = 0;
  world.freeze = T.GOAL_FREEZE_STEPS;
  world.suddenDeath =
    world.score[0] >= T.TARGET - 1 && world.score[1] >= T.TARGET - 1;
}

/** The slot that has won the match, or −1 while nobody has. */
export const winnerOf = (world: World): -1 | Slot =>
  world.score[0] >= T.TARGET ? 0 : world.score[1] >= T.TARGET ? 1 : -1;
