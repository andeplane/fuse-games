import { apart } from "./collide.js";
import { BTN, DOWN, LEFT, RIGHT } from "./input.js";
import { SUB, abs, div, isqrt } from "./math.js";
import { boxesAt, type MapDef } from "./maps.js";
import { type Rider, type World } from "./world.js";

import * as T from "./tuning.js";
export const UNIT = 1024;
/** The stick is centred when the target is this close sideways. */
export const DEAD = 3 * SUB;
/** It flaps when the target is this far above, and dives when it is this far below. */
const CLIMB = 4 * SUB,
  SINK = 26 * SUB,
  DIVE = 70 * SUB;
/** A slide is worth it from this far along the floor, and ends this close. */
const SLIDE_FROM = 110 * SUB,
  SLIDE_UNTIL = 40 * SUB;
/** A ball slower than this, in sub-units a step, is sitting: next to it on the floor the move is a lift. */
export const SITTING = 600;
/** A goal within `NUDGE_RANGE` and not above is nudged at: from `NUDGE_FROM` behind the ball, no faster than `NUDGE`. */
const NUDGE_RANGE = 300 * SUB,
  NUDGE_FROM = 60 * SUB,
  NUDGE = 3200;
/** The other rider this close to a sitting ball is pinning it. */
const PIN = 30 * SUB;
/** Running at least this fast, a lift takes the ball along. */
const CARRY = 4000;
/** A solid this close in front of it on the ground is one to hop. */
const HOP = 4 * SUB;
/** The keeper stops sliding and never dives. */
export function fly(
  world: World,
  rider: Rider,
  map: MapDef,
  { dx, dy }: { dx: number; dy: number },
) {
  const way = horizontalInput(dx);
  const press = (rider.prev & BTN) === 0 ? BTN : 0;
  if (rider.slide > 0) return way;
  if (rider.grounded)
    return groundTravel(world, rider, map, { dy, way, press });
  return airTravel(rider, { dy, way, press });
}

function horizontalInput(dx: number) {
  if (dx > DEAD) return RIGHT;
  return dx < -DEAD ? LEFT : 0;
}

interface TravelInput {
  dy: number;
  way: number;
  press: number;
}

function hopsKerb(world: World, rider: Rider, map: MapDef, way: number) {
  const stick = way & RIGHT ? 1 : way & LEFT ? -1 : 0;
  if (stick === 0) return false;
  return boxesAt(map, world.clock).some((box) => {
    const at = apart(box.cx, box.cy, rider.x, rider.y, map);
    return (
      at.dx * stick > 0 &&
      abs(at.dx) < box.hw + T.RIDER_R + HOP &&
      abs(at.dy) < box.hh + T.RIDER_R - SUB
    );
  });
}

function groundTravel(
  world: World,
  rider: Rider,
  map: MapDef,
  { dy, way, press }: TravelInput,
  slide = 0,
) {
  if (dy < -CLIMB || hopsKerb(world, rider, map, way)) return way | press;
  // The spot is below this ledge: walk off it.
  if (dy > SINK) return way || (rider.facing > 0 ? RIGHT : LEFT);
  return way | slide;
}

function airTravel(rider: Rider, { dy, way, press }: TravelInput) {
  if (dy < -CLIMB) {
    const rising =
      rider.vy < 0 ? div(rider.vy * rider.vy, 2 * T.GRAVITY_RISE) : 0;
    return way | (rising < -dy ? press : 0);
  }
  return dy > SINK ? way | DOWN : way;
}

interface Approach {
  dx: number;
  dy: number;
  fresh: boolean;
  door: boolean;
  shot: { ux: number; uy: number; along: number; reach: number };
}

function slowForNudge(
  world: World,
  rider: Rider,
  map: MapDef,
  travel: Approach,
) {
  const { reach, uy } = travel.shot;
  // A goal that is near and not above wants a nudge, not a shot that comes back off the far wall: lined up and
  // closing fast, it lets go of the stick, or pulls it back, until it is down to a walk.
  const gap = apart(world.ball.x, world.ball.y, rider.x, rider.y, map),
    far = isqrt(gap.dx * gap.dx + gap.dy * gap.dy);
  if (
    travel.door ||
    far <= 0 ||
    far >= NUDGE_FROM ||
    reach >= NUDGE_RANGE ||
    uy * 4 <= -UNIT
  )
    return;
  const closing = div(
    (rider.vx - world.ball.vx) * gap.dx + (rider.vy - world.ball.vy) * gap.dy,
    far,
  );
  if (closing <= NUDGE) return;
  const way = closing > 2 * NUDGE ? (gap.dx > 0 ? LEFT : RIGHT) : 0;
  // Dropping onto it too fast: a flap takes the edge off.
  if (!rider.grounded && gap.dy > 0 && rider.vy > NUDGE)
    return { way: way | (travel.fresh ? BTN : 0), lift: true };
  return { way, lift: false };
}
export function approachInput(
  world: World,
  rider: Rider,
  map: MapDef,
  travel: Approach,
) {
  const { dx, dy, fresh } = travel;
  const nudge = slowForNudge(world, rider, map, travel);
  const way = nudge?.way ?? horizontalInput(dx);
  if (nudge?.lift) return way;
  if (rider.slide > 0)
    // Keep sliding while there is floor to cover; letting go ends it with a hop.
    return abs(dx) > SLIDE_UNTIL && abs(dy) < SINK ? DOWN | BTN | way : way;
  if (rider.grounded) return groundApproach(world, rider, map, travel, way);
  const press = fresh ? BTN : 0;
  if (dy > DIVE && fresh && rider.vy < T.QUICK_DROP) return way | DOWN | BTN;
  return airTravel(rider, { dy, way, press });
}

function groundApproach(
  world: World,
  rider: Rider,
  map: MapDef,
  travel: Approach,
  way: number,
) {
  const {
    dx,
    dy,
    door,
    fresh,
    shot: { along },
  } = travel;
  // Next to the ball a jump is a lift, which is only wanted from behind it.
  const near = apart(rider.x, rider.y, world.ball.x, world.ball.y, map),
    lifts = abs(near.dx) < T.LIFT_X && abs(near.dy) < T.LIFT_Y,
    sitting = abs(world.ball.vx) < SITTING && abs(world.ball.vy) < SITTING;
  if (lifts && sitting && !door) {
    const lift = contestedLift(world, rider, map, travel, way);
    if (lift !== undefined) return lift;
  }
  // A jump next to the ball is a lift: wanted from behind it, and never on the way to a trapdoor.
  const press = fresh && (!lifts || (along < 0 && !door)) ? BTN : 0;
  const slide = abs(dx) > SLIDE_FROM && fresh ? DOWN | BTN : 0;
  return groundTravel(world, rider, map, { dy, way, press }, slide);
}

/** A sitting ball can be lifted over an opponent or carried past one. */
function contestedLift(
  world: World,
  rider: Rider,
  map: MapDef,
  travel: Approach,
  way: number,
) {
  const {
    fresh,
    shot: { ux, uy, along },
  } = travel;
  const pinned = world.riders.some((other) => {
    if (other.slot === rider.slot || other.zapped) return false;
    const gap = apart(other.x, other.y, world.ball.x, world.ball.y, map);
    return abs(gap.dx) + abs(gap.dy) < PIN;
  });
  if (along < 0) {
    // Bots take turns lifting a pinned ball.
    const turn = (div(world.step, 2 * T.STEPS_PER_TICK) + rider.slot) % 2 === 0;
    return uy < 0 || (pinned && turn) ? way | (fresh ? BTN : 0) : undefined;
  }
  if (!pinned) return undefined;
  // Run toward the goal before lifting the ball on the wrong side.
  const goalward = ux > 0 || (ux === 0 && rider.slot === 0) ? 1 : -1;
  return (
    (goalward > 0 ? RIGHT : LEFT) |
    (fresh && rider.vx * goalward > CARRY ? BTN : 0)
  );
}
