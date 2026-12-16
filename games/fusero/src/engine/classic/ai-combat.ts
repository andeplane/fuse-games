/* Altered Classic port of OpenLieroX CWormBot.cpp:1776–2633,2695–2809,
 * CProjectile.cpp:173–226 and MathLib.cpp:204–222.
 * Pinned 0a20c6d0a10ed63b28a15f05c771913c294efbf6. LGPL.
 * Jason Boettcher, Dark Charlie, Albert Zeyer and contributors.
 */
import {
  CLASSIC_PROJECTILES,
  weaponById,
  type ClassicProjectile,
  type ClassicWeapon,
} from "./catalog.js";
import { aiNow, type NativeAiFrame } from "./ai-state.js";
import { findAiTarget, setAiAim } from "./ai-targeting.js";
import { f, add, sub, mul } from "./physics-types.js";
import {
  aiRockBetween,
  traceAiWeapon,
  aiAimingAngle,
  aiWeaponCanHit,
} from "./ai-trajectory.js";
export {
  aiRockBetween,
  traceAiWeapon,
  aiAimingAngle,
  aiParabola,
  aiWeaponCanHit,
} from "./ai-trajectory.js";
import { randomInt, randomSigned } from "./random.js";
import {
  aiAreaFree,
  len,
  len2,
  minus,
  plus,
  point,
  PX_DIRT,
  PX_ROCK,
  type AiPoint,
} from "./ai-geometry.js";

import {
  currentWeapon,
  chooseAiWeapon,
  findAiClearingWeapon,
} from "./ai-loadout.js";
export {
  aiRopeAttached,
  chooseAiWeapon,
  findAiClearingWeapon,
} from "./ai-loadout.js";

export function canAiShootCurrent(frame: NativeAiFrame): boolean {
  const slot = frame.worm.slots[frame.worm.weapon];
  return (
    !!slot &&
    !slot.reloading &&
    slot.lastFire <= 0 &&
    !!weaponById(slot.weaponId)
  );
}

type ShotAttempt = "none" | "aiming" | "shoot";

function ballisticGravity(projectile: ClassicProjectile): number {
  let gravity = projectile.customGravity ? f(projectile.gravity!) : 100;
  let child: ClassicProjectile | undefined = projectile;
  const visited = new Set<number>();
  while (child && !visited.has(child.id)) {
    visited.add(child.id);
    if (child.customGravity) gravity = Math.max(gravity, f(child.gravity!));
    else if (gravity < 100) gravity = 100;
    if (child.timer?.projectiles) {
      if (child.timerTime >= 0.5) break;
    } else if (
      child.hit.projectiles ||
      child.playerHit.projectiles ||
      child.touch.projectiles
    )
      break;
    child = child.spawn
      ? CLASSIC_PROJECTILES[child.spawn.projectileId]
      : undefined;
  }
  return gravity;
}

function refreshSpread(frame: NativeAiFrame) {
  const { ai, world } = frame;
  // Native calculates spread without applying it to the worm angle.
  if (aiNow(frame) - ai.lastRandomChangeMs >= 500) {
    const magnitude = randomInt(world, [13, 8, 3, 0][ai.difficulty]!);
    // MathLib's SIGN evaluates a nonpositive first draw a second time.
    const sign = randomSigned(world) > 0 ? 1 : randomSigned(world) < 0 ? -1 : 0;
    ai.randomSpread = (magnitude * sign) | 0;
    ai.lastRandomChangeMs = aiNow(frame);
  }
}

function predictMotion(
  { worm }: NativeAiFrame,
  weapon: Extract<ClassicWeapon, { type: "projectile" }>,
  {
    enemy,
    target,
    difference,
  }: Pick<ShotTarget, "enemy" | "target" | "difference">,
) {
  // Native divides by zero for coincident worms and still consumes the spread RNG.
  const directionLength = len(difference);
  const direction = point(
    f(difference.x / directionLength),
    f(difference.y / directionLength),
  );
  const mySpeed = add(mul(direction.x, worm.vx), mul(direction.y, worm.vy));
  const speed = add(add(f(weapon.speed), mul(weapon.speedVar, 100)), mySpeed);
  if (speed < 0) return undefined;
  let x = sub(target.x, worm.x),
    y = sub(worm.y, target.y);
  const time = mul(
    speed !== 0 ? f(Math.sqrt(add(mul(x, x), mul(y, y))) / speed) : 0,
    0.7,
  );
  if (!(time < 0)) {
    x = add(x, mul(time, enemy.vx));
    y = sub(y, mul(time, enemy.vy));
  }
  return { x, y, speed };
}

function projectileShot(
  frame: NativeAiFrame,
  weapon: Extract<ClassicWeapon, { type: "projectile" }>,
  {
    enemy,
    target,
    difference,
    direct,
  }: {
    enemy: { vx: number; vy: number };
    target: AiPoint;
    difference: AiPoint;
    direct: boolean;
  },
): ShotAttempt {
  const { worm } = frame;
  const projectile = CLASSIC_PROJECTILES[weapon.projectileId]!;
  if (projectile.hit.type === 5 || projectile.hit.type === 6) return "none";

  const prediction = predictMotion(frame, weapon, {
    enemy,
    target,
    difference,
  });
  if (!prediction) return "none";
  const { x, y, speed } = prediction;
  const gravity = ballisticGravity(projectile);
  if (!aiAimingAngle(speed, gravity, x, y).good) return "none";

  refreshSpread(frame);
  if ((gravity <= 10 || speed >= 200) && !direct) return "none";
  const squared = len2(difference);
  if (!(squared >= 100)) return "none";
  if (!setAiAim(frame, target)) return "aiming";
  if (
    squared >= 2500 &&
    gravity >= 10 &&
    speed <= 200 &&
    !aiWeaponCanHit(frame, plus(worm, point(x, -y)))
  )
    return "none";
  return "shoot";
}

interface ShotTarget {
  enemy: { vx: number; vy: number };
  target: AiPoint;
  difference: AiPoint;
  distance: number;
  fraction: number;
}

function tryClearing(
  frame: NativeAiFrame,
  { target, difference, distance, fraction }: ShotTarget,
) {
  const { worm, controls } = frame;
  if (
    difference.y < 0 &&
    Math.abs(difference.y) > Math.abs(difference.x) &&
    sub(distance, fraction) > 40
  ) {
    const clearing = findAiClearingWeapon(frame);
    if (clearing >= 0 && aiRockBetween(frame.terrain, worm, target) <= 3) {
      worm.weapon = clearing;
      if (setAiAim(frame, target)) {
        controls.shoot = true;
        return true;
      }
      return false;
    }
  }
  return undefined;
}

function tryShot(
  frame: NativeAiFrame,
  { enemy, target, difference, distance, fraction }: ShotTarget,
  direct: boolean,
): ShotAttempt | false {
  const { worm } = frame;
  const selected = chooseAiWeapon(frame, distance, direct, fraction);
  if (selected < 0) return false;
  worm.weapon = selected;
  const weapon = currentWeapon(frame);
  if (!weapon) return false;
  let attempt: ShotAttempt = "none";
  if (weapon.type === "projectile") {
    attempt = projectileShot(frame, weapon, {
      enemy,
      target,
      difference,
      direct,
    });
  } else if (direct) {
    const dist = Math.trunc(distance);
    const inRange = weapon.beam.length >= dist;
    const aimed = setAiAim(frame, target);
    if (inRange && (aimed || dist <= 25)) attempt = "shoot";
  }
  return attempt;
}

function applyShot(
  frame: NativeAiFrame,
  attempt: ShotAttempt,
  target: AiPoint,
) {
  const { worm, controls, ai } = frame;
  // game.isClient() is false for the pinned local/listen-host timing profile.
  // Its client-only in-flight suicide avoidance block is consequently inactive.
  if (attempt !== "shoot") {
    ai.badAimMs += frame.deltaMs;
    if (ai.badAimMs > 4000) {
      const x = Math.trunc(worm.x),
        y = Math.trunc(sub(worm.y, 5));
      if (
        aiAreaFree(
          frame.terrain,
          { x1: x - 3, y1: y - 3, x2: x + 3, y2: y + 3 },
          PX_DIRT | PX_ROCK,
        )
      )
        controls.jump = true;
      ai.badAimMs = 0;
    }
    return attempt === "aiming";
  }
  ai.badAimMs = 0;
  ai.lastShootTarget = target;
  controls.shoot = true;
  ai.lastShootMs = aiNow(frame);
  return true;
}

/** CWormBot::AI_Shoot for Classic DeathMatch on the canonical native local/listen host. */
export function shootAi(frame: NativeAiFrame): boolean {
  if (!canAiShootCurrent(frame)) return false;
  const enemy = findAiTarget(frame);
  if (!enemy) return false;
  const { worm } = frame;
  const target = point(enemy.x, enemy.y),
    difference = minus(target, worm),
    distance = len(difference);
  const trace = traceAiWeapon(frame, target);

  const shot = {
    enemy,
    target,
    difference,
    distance,
    fraction: trace.fraction,
  };
  if (trace.type & PX_DIRT) {
    const cleared = tryClearing(frame, shot);
    if (cleared !== undefined) return cleared;
  }
  const direct = !(trace.type & (PX_DIRT | PX_ROCK));
  const attempt = tryShot(frame, shot, direct);
  return attempt === false ? false : applyShot(frame, attempt, target);
}
