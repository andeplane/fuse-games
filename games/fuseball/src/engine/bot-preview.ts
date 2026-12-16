import { apart, inShape } from "./collide.js";
import { drift } from "./gadgets.js";
import { SUB, abs } from "./math.js";
import { type MapDef } from "./maps.js";
import { stepWorld } from "./step.js";
import { copyWorld, type Rider, type Slot, type World } from "./world.js";

/** How far ahead it reads the ball's flight, in micro-steps, and how coarsely it looks for a meeting point. */
export const SIGHT = 180,
  STRIDE = 6;
/**
 * Within this of the ball it weighs what its touch would do: it plays `PREVIEW` micro-steps of what it means to hold,
 * then reads the ball's flight `FORESIGHT` micro-steps on.
 */
export const WARY = 64 * SUB,
  PREVIEW = 12,
  FORESIGHT = 420;
/** The speed it reckons it can close on the ball at, in sub-units a step: a little under a run. */
const PACE = 6500;
/** How far behind the ball it lines up, and how wide it swings to get round it. */
export const STANDOFF = 20 * SUB;
/** Where the ball is heading by itself: the meeting point it offers this rider, and the goal it ends in, if any. */
export interface Flight {
  x: number;
  y: number;
  /** The colour of the goal it falls into within `SIGHT`, or −1. */
  into: -1 | Slot;
}

/**
 * A ball flown forward from `(x, y)` at `(vx, vy)` with nobody touching it: gravity and the solids, as `step.ts`
 * moves it, for `steps` micro-steps or until it falls into a goal. With a `rider`, the point returned is the first
 * one that rider could reach in time; without, where the ball ends up.
 */
export function flight(
  world: World,
  map: MapDef,
  from: { x: number; y: number; vx: number; vy: number },
  steps: number,
  rider?: Rider,
): Flight {
  const ball = { x: from.x, y: from.y, vx: from.vx, vy: from.vy },
    barriers = world.barriers.map((barrier) => ({ ...barrier }));
  let meet: { x: number; y: number } | undefined;
  for (let step = 1; step <= steps; step++) {
    drift(ball, map, barriers, world.clock + step, false);
    const goal = map.goals.find((each) => inShape(ball.x, ball.y, each, map));
    if (goal) return { ...(meet ?? ball), into: goal.team };
    if (rider && !meet && step % STRIDE === 0) {
      const gap = apart(ball.x, ball.y, rider.x, rider.y, map),
        far = abs(gap.dx) + abs(gap.dy) - STANDOFF;
      if (far <= PACE * step) meet = { x: ball.x, y: ball.y };
    }
  }
  return { ...(meet ?? ball), into: -1 };
}

/**
 * Where the ball ends up if this rider holds `bits` for the next `PREVIEW` micro-steps: the world is copied and
 * stepped with the real rules (everyone else holding what they hold now), then the ball is flown on by itself.
 * The answer is the colour of the goal it falls into, or −1. This is how it sees that a touch would come back off a
 * wall and into the other colour's goal before it makes it.
 */
export function outcome(
  world: World,
  rider: Rider,
  bits: number,
  map: MapDef,
): -1 | Slot {
  const ahead = copyWorld(world),
    inputs = new Map(
      ahead.riders.map((each) => [
        each.id,
        each.index === rider.index ? bits : each.prev,
      ]),
    );
  for (let step = 0; step < PREVIEW; step++) {
    stepWorld(ahead, inputs);
    if (ahead.phase !== "play") return ahead.lastScorer;
  }
  return flight(ahead, map, ahead.ball, FORESIGHT).into;
}
