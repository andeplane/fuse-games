import { SUB, clamp } from "./math.js";
import { next } from "./rng.js";
import * as T from "./tuning.js";
import { type Platform } from "./level.js";
import { CAUSES, FX, type Cause, type Chopper, type World } from "./world.js";

export const flying = (chopper: Chopper): boolean =>
  chopper.alive && !chopper.exited;

/** Steps of play so far: the scroll ramp and the difficulty read this. */
export const played = (world: World): number =>
  Math.max(0, world.step - T.COUNTDOWN_STEPS);

export function random(world: World, n: number): number {
  const { value, state } = next(world.rng);
  world.rng = state;
  return n > 0 ? value % n : 0;
}
export const between = (world: World, low: number, high: number) =>
  low + random(world, high - low + 1);

export function effect(
  world: World,
  kind: number,
  x: number,
  y: number,
  slot = -1,
  data = 0,
): void {
  world.fx.push({ id: world.nextId++, at: world.step, kind, x, y, slot, data });
  if (world.fx.length > T.MAX_FX)
    world.fx.splice(0, world.fx.length - T.MAX_FX);
}

/** Circle against an axis-aligned box given by centre and half sizes. */
export function circleBox(
  cx: number,
  cy: number,
  r: number,
  bx: number,
  by: number,
  hw: number,
  hh: number,
): boolean {
  const qx = clamp(cx, bx - hw, bx + hw),
    qy = clamp(cy, by - hh, by + hh),
    dx = cx - qx,
    dy = cy - qy;
  return dx * dx + dy * dy < r * r;
}
export const platformBox = (platform: Platform) => ({
  x0: platform.x * SUB,
  x1: (platform.x + platform.w) * SUB,
  y0: platform.y * SUB,
  y1: (platform.y + platform.h) * SUB,
});

/** A contact that would kill: a shield turns it into a bounce, and grace after that ignores it. True if it died. */
export function hurt(world: World, chopper: Chopper, cause: Cause): boolean {
  // Once the round is decided the outro is a victory lap: contacts push, nobody dies and the result stands.
  if (chopper.grace > 0 || world.phase === "outro") return false;
  if (chopper.shield > 0) {
    chopper.shield = 0;
    chopper.grace = T.SHIELD_GRACE;
    effect(world, FX.shieldPop, chopper.x, chopper.y, chopper.slot);
    return false;
  }
  chopper.alive = false;
  chopper.endedAt = world.step;
  chopper.cause = CAUSES.indexOf(cause);
  chopper.landed = false;
  effect(world, FX.explode, chopper.x, chopper.y, chopper.slot);
  return true;
}
