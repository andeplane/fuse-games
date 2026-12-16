import { advanceBall } from "./ball-flight.js";
import {
  apart,
  carried,
  resolveSolids,
  type Space,
  type Touch,
} from "./collide.js";
import { meetGadgets } from "./gadgets.js";
import { abs, div, isqrt, toward } from "./math.js";
import { arenaOf, type Box, type MapDef } from "./maps.js";
import { type World } from "./world.js";
import { count, hold } from "./contact.js";

import * as T from "./tuning.js";
/**
 * The ball: gravity, the solids, then every rider touching it, all measured from where the solids left it, then the
 * bubbles, and the solids again so that nothing can push the ball into one.
 */
export function moveBall(
  world: World,
  boxes: readonly Box[],
  space: MapDef,
): void {
  const ball = world.ball;
  carried(ball, T.BALL_R, space, world.clock, T.CARRY_SLOP);
  if (advanceBall(ball, space, boxes) >= T.BOUNCE_FX)
    ball.bounces = count(ball.bounces);
  // The gadgets next: a field or a bumper throws it, a portal carries it, and the riders meet it where that left it.
  if (meetGadgets(arenaOf(world), world.barriers, ball) > 0)
    ball.bounces = count(ball.bounces);

  const { x, y } = ball;
  kickBall(world, space);
  bumpBall(world, space);
  if (ball.x !== x || ball.y !== y) unpin(world, { x, y }, boxes, space);
}

function kickBall(world: World, space: MapDef) {
  const ball = world.ball;
  let pushX = 0,
    pushY = 0,
    kickX = 0,
    kickY = 0,
    kickers = 0,
    kicker = -1,
    hard = false;
  const reach = T.RIDER_R + T.BALL_R;
  for (const rider of world.riders) {
    if (rider.zapped) continue;
    let { dx, dy } = apart(ball.x, ball.y, rider.x, rider.y, space);
    let d2 = dx * dx + dy * dy;
    if (d2 >= reach * reach) continue;
    if (d2 === 0) {
      dx = 0;
      dy = -1;
      d2 = 1;
    }
    const d = isqrt(d2),
      depth = reach - d;
    pushX += div(dx * depth, d);
    pushY += div(dy * depth, d);
    const closing = (ball.vx - rider.vx) * dx + (ball.vy - rider.vy) * dy;
    if (closing < 0) {
      kickX -= div(closing * dx * T.KICK_NUM, d2 * T.KICK_DEN);
      kickY -= div(closing * dy * T.KICK_NUM, d2 * T.KICK_DEN);
      if (div(-closing, d) >= T.BOUNCE_FX) hard = true;
    }
    kickers++;
    kicker = kickers === 1 ? rider.index : -1;
  }
  if (kickers) {
    ball.x += pushX;
    ball.y += pushY;
    ball.vx += kickX;
    ball.vy += kickY;
    ball.touch = kicker;
    if (hard) ball.bounces = count(ball.bounces);
  }
}

function pressure(world: World, space: Space, sideways: boolean) {
  const { ball } = world;
  let way = 0,
    pinned = false;
  const pinnedBy = (
    { x, y }: { x: number; y: number },
    { reach, tie }: { reach: number; tie: number },
  ) => {
    const { dx, dy } = apart(ball.x, ball.y, x, y, space),
      room = reach - T.PIN_SLACK;
    if (dx * dx + dy * dy >= room * room) return false;
    if (sideways) way += dx > 0 ? 1 : dx < 0 ? -1 : tie;
    else way += dy > div(reach, 2) ? 1 : -1;
    pinned = true;
    return true;
  };
  for (const rider of world.riders)
    if (!rider.zapped)
      pinnedBy(rider, { reach: T.RIDER_R + T.BALL_R, tie: rider.facing });
  const pinning = world.bubbles.filter(
    (bubble, index) =>
      bubble.active &&
      pinnedBy(bubble, {
        reach: T.BALL_R + T.BUBBLE_R,
        tie: index % 2 === 0 ? 1 : -1,
      }),
  );
  return { way, pinned, pinning };
}
/**
 * The ball has been pushed by riders or bubbles from `from`: the solids take it back out, and when that
 * leaves it still under whoever pushed, it is pinned between the two. A pinned ball squirts out along the solid,
 * away from a rider or bubble beside it, or up the wall when the solid is one, so standing or landing on the ball
 * never buries it. A hard bubble that keeps the ball pinned with no way out gives: it pops.
 */
function unpin(
  world: World,
  from: { x: number; y: number },
  boxes: readonly Box[],
  space: Space,
): void {
  const ball = world.ball,
    solids = (): Touch =>
      resolveSolids(
        ball,
        T.BALL_R,
        boxes,
        space,
        T.BALL_BOUNCE_NUM,
        T.BALL_BOUNCE_DEN,
      );
  hold(ball, T.BALL_R, from);
  const heldX = ball.x,
    heldY = ball.y;
  solids();
  const backX = ball.x - heldX,
    backY = ball.y - heldY;
  // Unmoved by the solids: nothing is squeezing it against one.
  if (backX === 0 && backY === 0) return;
  // A floor or a ceiling pushed back: the way out is sideways. Otherwise it is a wall, and the way out is up it.
  const sideways = abs(backY) >= abs(backX);
  const { way, pinned, pinning } = pressure(world, space, sideways);
  if (!pinned) return;
  if (
    !escapePin(ball, solids, { way, sideways, withBubble: pinning.length > 0 })
  ) {
    // Pinned from both sides at once, or the way out is shut too (a corner): a bubble holding the ball there pops
    // rather than keep it.
    for (const bubble of pinning) {
      bubble.active = false;
      bubble.hard = false;
    }
  }
}
function escapePin(
  ball: World["ball"],
  solids: () => Touch,
  {
    sideways,
    way,
    withBubble,
  }: { sideways: boolean; way: number; withBubble: boolean },
) {
  // Squeezed, not struck: the speed it was given into the solid is not thrown back at whoever is on it.
  if (sideways) ball.vy = 0;
  else ball.vx = 0;
  if (way === 0) return false;
  const before = { x: ball.x, y: ball.y, vx: ball.vx, vy: ball.vy };
  /** Squirts the ball along the solid towards `side`; returns how far it got. */
  const squirt = (side: -1 | 1): number => {
    if (sideways) {
      ball.x += side * T.SQUIRT;
      if (ball.vx * side < T.SQUIRT) ball.vx = side * T.SQUIRT;
    } else {
      ball.y += side * T.SQUIRT;
      if (ball.vy * side < T.SQUIRT) ball.vy = side * T.SQUIRT;
    }
    solids();
    return (sideways ? ball.x - before.x : ball.y - before.y) * side;
  };
  const side = way > 0 ? 1 : -1;
  const minimum = div(T.SQUIRT, 2);
  if (squirt(side) >= minimum) return true;
  // The way out is shut (a corner): the ball goes the other way instead, under whoever is on it, and comes out
  // on their far side over the next steps.
  Object.assign(ball, before);
  const back = squirt(side > 0 ? -1 : 1);
  if (back < minimum) Object.assign(ball, before);
  return back >= minimum && !withBubble;
}

/**
 * The ball against the bubbles, anybody's: a bubble halves the ball's speed and throws it away from its centre.
 * A normal bubble pops doing it; a hard one stays. Every bubble is measured from the same ball, and their throws
 * are summed.
 */
function bumpBall(world: World, space: Space): void {
  const ball = world.ball,
    reach = T.BALL_R + T.BUBBLE_R;
  let pushX = 0,
    pushY = 0,
    throwX = 0,
    throwY = 0,
    bumps = 0,
    owner = -1;
  for (let index = 0; index < world.bubbles.length; index++) {
    const bubble = world.bubbles[index]!;
    if (!bubble.active) continue;
    const { dx, dy } = apart(ball.x, ball.y, bubble.x, bubble.y, space),
      d2 = dx * dx + dy * dy;
    if (d2 >= reach * reach) continue;
    const out = toward(dx, dy, reach - isqrt(d2)),
      away = toward(dx, dy, T.BUMP);
    pushX += out.x;
    pushY += out.y;
    throwX += away.x;
    throwY += away.y;
    bumps++;
    owner = bumps === 1 ? index : -1;
    if (!bubble.hard) bubble.active = false;
  }
  if (!bumps) return;
  ball.x += pushX;
  ball.y += pushY;
  ball.vx = div(ball.vx, 2) + throwX;
  ball.vy = div(ball.vy, 2) + throwY;
  ball.touch = owner;
  ball.bounces = count(ball.bounces);
}
