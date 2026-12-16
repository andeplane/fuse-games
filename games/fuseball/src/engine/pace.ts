import { apart, inShape } from "./collide.js";
import { SUB, div, isqrt } from "./math.js";
import { arenaOf } from "./maps.js";
import { type World } from "./world.js";

import * as T from "./tuning.js";
/** Whether the ball is in play with its centre inside a cloud: what slows the arena down. */
export function slowed(world: World): boolean {
  if (world.phase !== "play") return false;
  const map = arenaOf(world);
  return map.clouds.some((cloud) =>
    inShape(world.ball.x, world.ball.y, cloud, map),
  );
}

/** The speed the ball's place in the clouds asks for: slower the nearer a cloud's centre, or −1 outside them all. */
function cloudSpeed(world: World): number {
  const map = arenaOf(world);
  let speed = -1;
  for (const cloud of map.clouds) {
    if (!inShape(world.ball.x, world.ball.y, cloud, map)) continue;
    const { dx, dy } = apart(
        world.ball.x,
        world.ball.y,
        cloud.x * SUB,
        cloud.y * SUB,
        map,
      ),
      here =
        T.CLOUD_SPEED_CORE +
        div(
          (T.CLOUD_SPEED_EDGE - T.CLOUD_SPEED_CORE) * isqrt(dx * dx + dy * dy),
          cloud.r * SUB,
        );
    if (speed < 0 || here < speed) speed = here;
  }
  return speed;
}

/** The pace of one log tick: the speed, hold and leftover it leaves in the world, and the micro-steps it runs. */
interface Pace {
  speed: number;
  budget: number;
  linger: number;
  steps: number;
}

function paceOf(world: World): Pace {
  // A goal's freeze: the clock runs on at its full six steps a tick, each of which moves nothing. The last tick of
  // it runs only what is left, so the zap starts on a tick of its own.
  if (world.freeze > 0)
    return {
      speed: 0,
      budget: 0,
      linger: 0,
      steps: Math.min(T.STEPS_PER_TICK, world.freeze),
    };
  let speed = T.SPEED_FULL,
    linger = 0;
  if (world.phase === "zap") speed = T.ZAP_SPEED;
  else if (world.phase === "play") {
    let target = cloudSpeed(world);
    linger = world.linger;
    if (target >= 0) linger = T.SLOW_HOLD_TICKS;
    else if (linger > 0) {
      linger--;
      target = world.speed;
    } else target = T.SPEED_FULL;
    speed =
      world.speed > target
        ? Math.max(target, world.speed - T.SLOW_EASE_IN)
        : Math.min(target, world.speed + T.SLOW_EASE_OUT);
  } else return { speed, budget: 0, linger, steps: T.STEPS_PER_TICK };
  const owed = world.budget + speed * T.STEPS_PER_TICK;
  return {
    speed,
    budget: owed % T.SPEED_FULL,
    linger,
    steps: div(owed, T.SPEED_FULL),
  };
}

/**
 * How many micro-steps the next 50 ms log tick runs, read from the world as it stands at the start of the tick:
 * six at full speed and through a goal's freeze (where they move nothing), fewer in slow motion, never fewer than
 * one. It changes nothing; `paceTick` gives the same answer and sets the pace.
 */
export const stepsPerTick = (world: World): number => paceOf(world).steps;

/**
 * Starts a log tick: eases the arena's speed toward what the ball's place asks for, and returns the micro-steps
 * this tick runs. Call it once per log tick, before the tick's `stepWorld` calls.
 */
export function paceTick(world: World): number {
  const pace = paceOf(world);
  world.speed = pace.speed;
  world.budget = pace.budget;
  world.linger = pace.linger;
  return pace.steps;
}
