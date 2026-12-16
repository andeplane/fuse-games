import { SUB, clamp, div, px, toward, wave } from "./math.js";
import * as T from "./tuning.js";
import { EXIT_X, sawY, segmentsNear, span, type Platform } from "./level.js";
import { DOWN, LEFT, RIGHT, UP } from "./input.js";
import { FX, rightEdge, type Chopper, type World } from "./world.js";
import { played, effect, circleBox, platformBox, hurt } from "./contacts.js";

function applyLift(
  world: World,
  chopper: Chopper,
  bits: number,
  stunned: boolean,
) {
  if (
    !chopper.engaged &&
    (bits & (UP | DOWN) || played(world) >= T.START_HOVER)
  )
    chopper.engaged = true;
  if (!chopper.engaged) chopper.vy -= div(chopper.vy, 4);
  else if (world.lift === "classic") {
    if (bits & UP) {
      let lift = chopper.turbo > 0 ? div(T.LIFT * 1150, 1000) : T.LIFT;
      if (stunned) lift = div(lift * T.STUN_LIFT, 1000);
      chopper.vy -= lift;
      chopper.landed = false;
    }
    chopper.vy = clamp(chopper.vy + T.GRAVITY, -T.MAX_RISE, T.MAX_FALL);
  } else {
    const thrust = stunned ? div(T.THRUST * T.STUN_LIFT, 1000) : T.THRUST,
      up = (bits & UP) !== 0,
      down = (bits & DOWN) !== 0;
    if (up && !down) {
      chopper.vy -= thrust;
      chopper.landed = false;
    } else if (down && !up) chopper.vy += thrust;
    else chopper.vy -= div(chopper.vy, 8);
    chopper.vy = clamp(
      chopper.vy + T.THRUST_GRAVITY,
      -T.THRUST_MAX,
      T.THRUST_MAX,
    );
  }
}
function steer(world: World, chopper: Chopper, bits: number, stunned: boolean) {
  // A knocked chopper wobbles, which is what makes a nudge dangerous near the rock.
  if (stunned)
    chopper.vx += div(wave(world.step + chopper.slot * 5, 16) * px(0.2), 1000);
  const dir = (bits & RIGHT ? 1 : 0) - (bits & LEFT ? 1 : 0),
    max = chopper.turbo > 0 ? T.TURBO_AIRSPEED : T.MAX_AIRSPEED,
    accel = stunned ? div(T.H_ACCEL * T.STUN_STEER, 1000) : T.H_ACCEL,
    target = dir * max;
  if (dir) chopper.face = dir as 1 | -1;
  if (chopper.vx < target)
    chopper.vx = Math.min(target, chopper.vx + (dir > 0 ? accel : T.H_DRAG));
  else if (chopper.vx > target)
    chopper.vx = Math.max(target, chopper.vx - (dir < 0 ? accel : T.H_DRAG));
}

interface Bounds {
  hw: number;
  hh: number;
  x0: number;
  x1: number;
  lastY: number;
}

function platformContact(
  world: World,
  chopper: Chopper,
  platform: Platform,
  { hw, hh, x0, x1, lastY }: Bounds,
) {
  const box = platformBox(platform);
  if (
    x1 <= box.x0 ||
    x0 >= box.x1 ||
    chopper.y + hh <= box.y0 ||
    chopper.y - hh >= box.y1
  )
    return "clear";
  if (lastY + hh <= box.y0 + px(1) && chopper.vy >= 0) {
    chopper.y = box.y0 - hh;
    chopper.vy = 0;
    return "landed";
  }
  if (hurt(world, chopper, "platform")) return "lost";
  if (lastY - hh >= box.y1 - px(1)) {
    chopper.y = box.y1 + hh + px(2);
    chopper.vy = px(2.5);
  } else {
    const left = chopper.x * 2 < box.x0 + box.x1;
    chopper.x = left ? box.x0 - hw - px(2) : box.x1 + hw + px(2);
    chopper.vx = left ? -px(3) : px(3);
  }

  return "bounced";
}

function wallContact(world: World, chopper: Chopper, bounds: Bounds) {
  const { hw, hh, x0, x1 } = bounds;
  // The crush zone.
  if (x0 < world.crushX) {
    if (hurt(world, chopper, "crush")) return true;
    chopper.x = world.crushX + hw + px(30);
    chopper.vx = px(4);
  }
  // The cave's rock.
  const open = span(world.seed, x0, x1);
  if (chopper.y - hh < open.ceiling) {
    if (hurt(world, chopper, "wall")) return true;
    chopper.y = open.ceiling + hh + px(2);
    chopper.vy = Math.max(chopper.vy, px(2.5));
  } else if (chopper.y + hh > open.floor) {
    if (hurt(world, chopper, "wall")) return true;
    chopper.y = open.floor - hh - px(2);
    chopper.vy = Math.min(chopper.vy, -px(3.5));
  }

  return false;
}
function caveContact(world: World, chopper: Chopper, bounds: Bounds) {
  if (wallContact(world, chopper, bounds)) return;
  const { hw, hh, x0, x1 } = bounds;
  let standing = false;
  for (const part of segmentsNear(world.seed, div(x0, SUB), div(x1, SUB) + 1)) {
    // Floating rocks: a landing pad on top, deadly anywhere else.
    for (const platform of part.platforms) {
      const outcome = platformContact(world, chopper, platform, bounds);
      if (outcome === "lost") return;
      if (outcome === "landed") standing = true;
    }
    for (const saw of part.saws) {
      const cx = saw.x * SUB,
        cy = sawY(saw, world.step) * SUB,
        r = (saw.r - 3) * SUB;
      if (!circleBox(cx, cy, r, chopper.x, chopper.y, hw, hh)) continue;
      if (hurt(world, chopper, "saw")) return;
      const away = toward(chopper.x - cx, chopper.y - cy, px(4));
      chopper.vx = away.x;
      chopper.vy = away.y;
    }
  }
  chopper.landed = standing;
}

export function fly(world: World, chopper: Chopper): void {
  const bits = chopper.input,
    stunned = chopper.stun > 0;

  applyLift(world, chopper, bits, stunned);
  steer(world, chopper, bits, stunned);
  const lastY = chopper.y;
  chopper.x += world.scroll + chopper.vx;
  chopper.y += chopper.vy;
  const right = rightEdge(world) - T.RIGHT_MARGIN;
  if (chopper.x > right) {
    chopper.x = right;
    if (chopper.vx > 0) chopper.vx = 0;
  }
  if (chopper.x + T.CHOPPER_HW >= EXIT_X * SUB) {
    chopper.exited = true;
    chopper.endedAt = world.step;
    chopper.landed = false;
    effect(world, FX.exit, chopper.x, chopper.y, chopper.slot);
    return;
  }

  const hw = T.CHOPPER_HW,
    hh = T.CHOPPER_HH,
    x0 = chopper.x - hw,
    x1 = chopper.x + hw;

  caveContact(world, chopper, { hw, hh, x0, x1, lastY });
}
