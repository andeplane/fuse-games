import {
  apart,
  carried,
  landLedges,
  resolveSolids,
  type Space,
  type Touch,
} from "./collide.js";
import { BTN, DOWN, LEFT, RIGHT } from "./input.js";
import { abs, clamp, div, isqrt } from "./math.js";
import { ledgeBoxesOf, type Box, type MapDef } from "./maps.js";
import { type Bubble, type Rider, type World } from "./world.js";
import { count, hold } from "./contact.js";

import * as T from "./tuning.js";
const stickOf = (bits: number): -1 | 0 | 1 =>
  bits & RIGHT ? 1 : bits & LEFT ? -1 : 0;

/** A slide's speed with `left` steps to go: fastest at the start, easing to a run. */
const slideSpeed = (left: number): number =>
  T.SLIDE_END + div((T.SLIDE_START - T.SLIDE_END) * left, T.SLIDE_STEPS);

/** What the riders' jumps do to the ball this step, summed over both before it is applied. */
interface Lift {
  riders: number;
  vx: number;
  /** The lifter's place in the riders, or −1 when several lift at once. */
  by: number;
}

function popUp(rider: Rider): void {
  rider.slide = 0;
  rider.vy = -T.SLIDE_POP;
  rider.grounded = false;
}

function groundPress(
  world: World,
  rider: Rider,
  bits: number,
  space: Space,
  lift: Lift,
) {
  if (bits & DOWN) {
    rider.slide = T.SLIDE_STEPS;
    const stick = stickOf(bits);
    if (stick) rider.facing = stick;
    return;
  }
  rider.vy = (rider.vy < 0 ? rider.vy : 0) - T.JUMP;
  rider.grounded = false;
  rider.jumps = count(rider.jumps);
  const ball = world.ball;
  if (ball.live) {
    const { dx, dy } = apart(ball.x, ball.y, rider.x, rider.y, space);
    if (abs(dx) < T.LIFT_X && abs(dy) < T.LIFT_Y) {
      lift.riders++;
      lift.vx += div(rider.vx * T.LIFT_CARRY_NUM, T.LIFT_CARRY_DEN);
      lift.by = lift.riders === 1 ? rider.index : -1;
    }
  }
}
/** The button: jump, lift, air-jump, quick drop or slide, from the rider's state before this step. */
function control(
  world: World,
  rider: Rider,
  bits: number,
  space: Space,
  lift: Lift,
): void {
  const pressed = (bits & BTN) !== 0 && (rider.prev & BTN) === 0;
  if (rider.slide > 0) {
    // A slide ends when the button comes up, the ground runs out or its time does, and always with a hop.
    if (!(bits & BTN) || !rider.grounded) popUp(rider);
    else if (--rider.slide === 0) popUp(rider);
    return;
  }
  if (!pressed) return;
  if (rider.grounded) return groundPress(world, rider, bits, space, lift);
  if (bits & DOWN) rider.vy = (rider.vy > 0 ? rider.vy : 0) + T.QUICK_DROP;
  else rider.vy = (rider.vy < 0 ? rider.vy : 0) - T.JUMP;
  rider.jumps = count(rider.jumps);
  // Every press in the air leaves the rider's one bubble where they are; it is hard until the button comes up.
  const bubble = world.bubbles[rider.index]!;
  bubble.active = true;
  bubble.hard = true;
  bubble.x = rider.x;
  bubble.y = rider.y;
  bubble.seq = count(bubble.seq);
}

/**
 * A rider against a bubble of the other side: touching a normal one pops it, and a hard one throws the rider back
 * off its surface and stays. Their own side's bubbles are nothing to them.
 */
function meetBubble(rider: Rider, bubble: Bubble, space: Space): void {
  if (rider.zapped || !bubble.active) return;
  let { dx, dy } = apart(rider.x, rider.y, bubble.x, bubble.y, space);
  let d2 = dx * dx + dy * dy;
  const reach = T.RIDER_R + T.BUBBLE_R;
  if (d2 >= reach * reach) return;
  if (!bubble.hard) {
    bubble.active = false;
    rider.pops = count(rider.pops);
    return;
  }
  if (d2 === 0) {
    dx = 0;
    dy = -1;
    d2 = 1;
  }
  const d = isqrt(d2),
    depth = reach - d;
  rider.x += div(dx * depth, d);
  rider.y += div(dy * depth, d);
  const closing = rider.vx * dx + rider.vy * dy;
  if (closing < 0) {
    rider.vx -= div(2 * closing * dx, d2);
    rider.vy -= div(2 * closing * dy, d2);
  }
  // Bounced off: whatever the rider was doing on the ground is over.
  rider.slide = 0;
}

/** A mover's carry, then gravity, running and drag, then the move, the ledges and the solids. */
function moveRider(
  rider: Rider,
  bits: number,
  boxes: readonly Box[],
  space: MapDef,
  step: number,
): void {
  const stick = stickOf(bits);
  carried(rider, T.RIDER_R, space, step, T.CARRY_SLOP);
  if (rider.slide > 0) rider.vx = rider.facing * slideSpeed(rider.slide);
  else {
    if (stick) {
      rider.facing = stick;
      // Reversing the stick kills the speed the other way at once.
      if (rider.vx * stick < 0) rider.vx = 0;
      if (abs(rider.vx) < T.RUN_SPEED) rider.vx += stick * T.RUN_ACCEL;
    }
    rider.vx -= div(
      rider.vx,
      rider.grounded && !stick ? T.GROUND_DRAG : T.DRAG,
    );
    if (!stick && abs(rider.vx) < T.DRAG) rider.vx = 0;
  }
  rider.vy += rider.vy < 0 ? T.GRAVITY_RISE : T.GRAVITY_FALL;
  if (bits & DOWN) rider.vy += T.GRAVITY_DOWN;
  rider.vx = clamp(rider.vx, -T.MAX_VX, T.MAX_VX);
  rider.vy = clamp(rider.vy, -T.MAX_RISE, T.MAX_FALL);
  rider.x += rider.vx;
  rider.y += rider.vy;
  const touch: Touch = { hit: false, ground: false, impact: 0 };
  // Holding down drops a rider through a ledge; one in a slide is holding down to slide and stays on it.
  if (!(bits & DOWN) || rider.slide > 0)
    landLedges(
      rider,
      T.RIDER_R,
      ledgeBoxesOf(space),
      space,
      0,
      1,
      T.LEDGE_SLOP,
      touch,
    );
  rider.grounded =
    resolveSolids(rider, T.RIDER_R, boxes, space, 0, 1).ground || touch.ground;
}

/** Two riders in contact are pushed apart by the same amount and trade their speed along the line between them. */
function bumpRiders(a: Rider, b: Rider, space: Space): void {
  if (a.zapped || b.zapped) return;
  const { dx, dy } = apart(a.x, a.y, b.x, b.y, space),
    d2 = dx * dx + dy * dy,
    reach = 2 * T.RIDER_R;
  if (d2 >= reach * reach || d2 === 0) return;
  const d = isqrt(d2),
    depth = reach - d,
    sx = div(dx * depth, 2 * d),
    sy = div(dy * depth, 2 * d);
  a.x += sx;
  a.y += sy;
  b.x -= sx;
  b.y -= sy;
  const closing = (a.vx - b.vx) * dx + (a.vy - b.vy) * dy;
  if (closing >= 0) return;
  const ix = div(closing * dx, d2),
    iy = div(closing * dy, d2);
  a.vx -= ix;
  a.vy -= iy;
  b.vx += ix;
  b.vy += iy;
}

// A bubble stays hard only while its owner keeps holding the press that placed it.
export function soften(world: World, bits: readonly number[]) {
  const { riders, bubbles } = world;
  for (const rider of riders)
    if (!(bits[rider.index]! & BTN)) bubbles[rider.index]!.hard = false;
}
export function advanceRiders(
  world: World,
  bits: readonly number[],
  map: MapDef,
  boxes: readonly Box[],
) {
  const { riders, bubbles } = world;
  const lift: Lift = { riders: 0, vx: 0, by: -1 };
  for (const rider of riders)
    control(world, rider, bits[rider.index]!, map, lift);
  if (lift.riders) {
    world.ball.vy = -T.LIFT_SPEED;
    world.ball.vx += lift.vx;
    world.ball.touch = lift.by;
    world.ball.bounces = count(world.ball.bounces);
  }
  soften(world, bits);
  for (const rider of riders)
    if (!rider.zapped)
      moveRider(rider, bits[rider.index]!, boxes, map, world.clock);
  const was = riders.map((rider) => ({ x: rider.x, y: rider.y }));
  for (const rider of riders)
    for (const other of riders)
      if (other.slot !== rider.slot)
        meetBubble(rider, bubbles[other.index]!, map);
  for (let i = 0; i < riders.length; i++)
    for (let j = i + 1; j < riders.length; j++)
      bumpRiders(riders[i]!, riders[j]!, map);
  // A rider thrown by a bubble or shouldered by another rider is not thrown into a solid.
  for (const rider of riders) {
    const from = was[rider.index]!;
    if (rider.x === from.x && rider.y === from.y) continue;
    hold(rider, T.RIDER_R, from);
    resolveSolids(rider, T.RIDER_R, boxes, map, 0, 1);
  }
}
