import * as T from "./tuning.js";
import { freshBarriers } from "./gadgets.js";
import { BTN } from "./input.js";
import { arenaOf } from "./maps.js";
import { type World } from "./world.js";

function validPace(world: World) {
  const { phase, phaseSteps } = world;
  // The pace: stopped exactly while a goal's freeze lasts, a quarter speed for the rest of the zap, slowed only in
  // play, and never so slow that a log tick would run no step.
  const { speed, budget, linger, freeze } = world;
  if (freeze > 0)
    return (
      phase === "zap" &&
      speed === 0 &&
      phaseSteps === T.ZAP_STEPS &&
      linger === 0 &&
      budget === 0
    );
  if (speed < T.MIN_SPEED) return false;
  switch (phase) {
    case "play":
      return speed >= T.CLOUD_SPEED_CORE;
    case "zap":
      return speed === T.ZAP_SPEED && linger === 0;
    default:
      return speed === T.SPEED_FULL && budget === 0 && linger === 0;
  }
}
function validPhase(world: World) {
  const { phase, phaseSteps } = world;
  // Every point starts its barriers afresh: in a countdown no field is worn and no gate is open.
  if (phase === "countdown") {
    const fresh = freshBarriers(arenaOf(world));
    if (
      world.barriers.some(
        (barrier, i) => barrier.timer !== 0 || barrier.left !== fresh[i]?.left,
      )
    )
      return false;
  }
  // Timers: a countdown or a zap is always running down, and nothing else has one.
  if (
    phase === "countdown" &&
    (phaseSteps < 1 || phaseSteps > T.COUNTDOWN_STEPS)
  )
    return false;
  if (phase === "zap" && (phaseSteps < 1 || phaseSteps > T.ZAP_STEPS))
    return false;
  if ((phase === "play" || phase === "over") && phaseSteps !== 0) return false;
  return true;
}
function validScore(world: World, scored: boolean) {
  const { phase, score, lastScorer } = world,
    total = score[0] + score[1],
    won = score[0] === T.TARGET || score[1] === T.TARGET;
  // The score: one winner at most, the match over exactly when a zap has run out on a winning point.
  if (score[0] === T.TARGET && score[1] === T.TARGET) return false;
  if (phase === "over" ? !won : won && phase !== "zap") return false;
  if (lastScorer === -1 ? total !== 0 : score[lastScorer] === 0) return false;
  if (scored && lastScorer === -1) return false;
  if (
    world.suddenDeath !== (score[0] >= T.TARGET - 1 && score[1] >= T.TARGET - 1)
  )
    return false;
  return true;
}
function validGoals({ score, riders }: World) {
  // Every point is a goal by one of the side's riders or an own goal by one of the other side's.
  for (const team of [0, 1] as const) {
    let points = 0;
    for (const rider of riders)
      points += rider.slot === team ? rider.goals : rider.ownGoals;
    if (points !== score[team]) return false;
  }
  return true;
}
function validRiders(
  { riders, lastScorer, bubbles, phase }: World,
  scored: boolean,
) {
  // Only the side the last point went against is zapped, from the goal until the next point.
  for (const rider of riders) {
    const struck = scored && rider.slot !== lastScorer;
    if (rider.zapped !== struck) return false;
    if (rider.zapped && (rider.vx !== 0 || rider.vy !== 0 || rider.slide !== 0))
      return false;
  }
  // A bubble is hard only while its owner holds the button; there are none during a countdown.
  for (const rider of riders) {
    const bubble = bubbles[rider.index]!;
    if (bubble.hard && !(rider.prev & BTN)) return false;
    if (bubble.active && phase === "countdown") return false;
  }
  return true;
}
/** The checks that tie fields together: a world no sequence of steps could reach is refused. */
export function consistent(world: World): boolean {
  const { riders, ball, phase } = world,
    scored = phase === "zap" || phase === "over";
  if (new Set(riders.map((rider) => rider.id)).size !== riders.length)
    return false;
  if (ball.live === scored) return false;
  if (!ball.live && (ball.vx !== 0 || ball.vy !== 0)) return false;
  return (
    validPace(world) &&
    validPhase(world) &&
    validScore(world, scored) &&
    validGoals(world) &&
    validRiders(world, scored)
  );
}
