/* Altered Classic DeathMatch port of CWormBot.cpp:2869–2983,3200–3942,3951–4034.
 * OpenLieroX 0a20c6d0a10ed63b28a15f05c771913c294efbf6. LGPL.
 * Jason Boettcher, Dark Charlie, Albert Zeyer and contributors.
 */
import { aiNow, type NativeAiFrame } from "./ai-state.js";
import { aiTargetPosition, reloadAiWeapons, setAiAim } from "./ai-targeting.js";
import {
  aiRopeAttached,
  findAiClearingWeapon,
  traceAiWeapon,
} from "./ai-combat.js";
import { advancePath, createAiPath, findAiShootingSpot } from "./ai-route.js";
import { weaponById } from "./catalog.js";
import { cos, sin } from "./math.js";
import { ropeForce, shootRope } from "./physics.js";
import {
  CLASSIC_PHYSICS,
  add,
  f,
  mul,
  sub,
  seconds,
  faceDirection,
} from "./physics-types.js";
import { randomSigned } from "./random.js";
import {
  len,
  len2,
  minus,
  normalized,
  plus,
  point,
  times,
  traceLine,
  traceWorm,
  fastTrace,
  PX_DIRT,
  PX_EMPTY,
  PX_ROCK,
  type AiPoint,
} from "./ai-geometry.js";

export { aiIsInAir, createAiPath, findAiShootingSpot } from "./ai-route.js";

export function bestAiRopeSpot(
  frame: NativeAiFrame,
  targetPosition: AiPoint,
): AiPoint {
  const { worm, terrain } = frame;
  let dir = minus(targetPosition, worm);
  if (len2(dir) < f(0.001)) return { ...targetPosition };
  dir = times(dir, f(Math.trunc(CLASSIC_PHYSICS.ropeMaxLength) / len(dir)));
  dir = point(-dir.y, dir.x);
  const target = point(targetPosition.x, sub(targetPosition.y, 30)),
    aim = faceDirection(worm);
  const step = mul(0.05, f(Math.PI)),
    cosine = f(cos(-step)),
    sine = f(sin(-step));
  let best = { ...targetPosition },
    bestValue = -1;
  for (let angle = 0; angle < f(Math.PI); angle = add(angle, step)) {
    fastTrace(terrain, plus(worm, dir), worm, PX_DIRT | PX_ROCK, (x, y) => {
      const suggestion = point(x, y);
      let distance = len(minus(worm, suggestion));
      if (distance < 30 || (worm.y > target.y && y > sub(worm.y, 10)))
        return false;
      const targetDistance = len(minus(suggestion, target));
      const proximity =
        targetDistance !== 0 ? f(1 / targetDistance) : f(999999999999999);
      // Native uses the absolute suggestion vector, not suggestion minus worm.
      const suggestionLength = len(suggestion);
      const angleDiff = len(
        minus(
          aim,
          point(
            f(suggestion.x / suggestionLength),
            f(suggestion.y / suggestionLength),
          ),
        ),
      );
      const alignment = angleDiff !== 0 ? f(1 / angleDiff) : f(999999999999999);
      distance = mul(-distance, sub(distance, 200));
      if (distance < 0) distance = 0;
      let value = add(
        add(mul(proximity, 100000), mul(alignment, 10000)),
        mul(distance, 0.001),
      );
      if (sub(worm.y, target.y) > 40) value = proximity;
      if (bestValue < value) {
        bestValue = value;
        best = suggestion;
      }
      return false;
    });
    dir = point(
      add(mul(dir.x, cosine), mul(dir.y, -sine)),
      add(mul(dir.x, sine), mul(dir.y, cosine)),
    );
  }
  return bestValue < 0 ? { ...targetPosition } : best;
}

function jumpingDisadvantages(frame: NativeAiFrame): boolean {
  const node =
    frame.ai.currentNode === null
      ? undefined
      : frame.ai.path[frame.ai.currentNode];
  if (!node) return false;
  const dt = f(0.3),
    force = f(CLASSIC_PHYSICS.jumpForce);
  // The source accidentally uses jump force as gravity in this predictor.
  const dy = add(mul(mul(mul(force, dt), dt), 0.5), mul(force, dt));
  return !traceWorm(frame.terrain, node, plus(frame.worm, point(0, dy))).clear;
}
export function jumpAi(frame: NativeAiFrame): boolean {
  const { ai, worm } = frame;
  if (
    seconds(aiNow(frame) - ai.lastJumpMs) > f(0.3) &&
    worm.onGround &&
    !jumpingDisadvantages(frame)
  ) {
    ai.lastJumpMs = aiNow(frame);
    frame.controls.jump = true;
  }
  return frame.controls.jump;
}
function movingDisadvantages(frame: NativeAiFrame, target: AiPoint): boolean {
  let speed = frame.worm.onGround
    ? CLASSIC_PHYSICS.groundSpeed
    : CLASSIC_PHYSICS.airSpeed;
  if (frame.worm.facing === -1) speed = -speed;
  const dx = mul(
    Math.max(-30, Math.min(30, add(frame.worm.vx, mul(speed, 90)))),
    0.3,
  );
  return !traceWorm(frame.terrain, target, plus(frame.worm, point(dx, 0)))
    .clear;
}

export function simpleMoveAi(frame: NativeAiFrame, haveTarget: boolean): void {
  const { worm, ai, controls, world } = frame;
  controls.move = true;
  controls.shoot = false;
  controls.jump = false;
  refreshTarget(frame);
  setAiAim(frame, ai.targetPosition);
  const trace = traceLine(frame.terrain, ai.targetPosition, worm, 1);
  if (trace.fraction < 0.75 || ai.targetPosition.y < worm.y) {
    if (haveTarget && aiNow(frame) - ai.lastFaceMs > 1000) {
      worm.facing = worm.facing === 1 ? -1 : 1;
      ai.lastFaceMs = aiNow(frame);
    }
    const target = plus(
      worm,
      point(
        mul(randomSigned(world), 10),
        add(mul(randomSigned(world), 10), 10),
      ),
    );
    if (setAiAim(frame, target)) shootRope(worm, faceDirection(worm));
    else {
      jumpAi(frame);
      controls.move = true;
      worm.rope = null;
    }
    return;
  }
  worm.rope = null;
}

function refreshTarget(frame: NativeAiFrame) {
  const { ai } = frame;
  ai.targetPosition = aiTargetPosition(frame);
  if (ai.targetType === "worm" && ai.targetWormId !== null)
    ai.targetPosition = findAiShootingSpot(frame);
}

function updateRopeTimers(frame: NativeAiFrame) {
  const { worm, ai } = frame;
  ai.ropeAttachedMs = aiRopeAttached(frame)
    ? ai.ropeAttachedMs + frame.deltaMs
    : 0;
  if (ai.ropeAttachedMs > 5000) {
    worm.rope = null;
    ai.ropeAttachedMs = 0;
  }
  ai.ropeFlightMs =
    worm.rope?.state === "shooting" && !aiRopeAttached(frame)
      ? ai.ropeFlightMs + frame.deltaMs
      : 0;
  if (ai.ropeFlightMs >= 2000) {
    worm.rope = null;
    ai.ropeFlightMs = 0;
  }
}

function avoidNearbyWorms(frame: NativeAiFrame) {
  const { worm, ai, terrain } = frame;
  if (ai.gameType === "100lt" && worm.onGround) {
    for (const enemy of frame.targets)
      if (enemy.id !== worm.id && len2(minus(worm, enemy)) <= 2500)
        if (traceLine(terrain, enemy, worm).type & PX_EMPTY) jumpAi(frame);
  }
}

function escapeStuckPosition(frame: NativeAiFrame) {
  const { ai, worm, controls } = frame;
  controls.move = true;
  jumpAi(frame);
  if (aiNow(frame) - ai.lastFaceMs >= 500) {
    worm.facing = worm.facing === 1 ? -1 : 1;
    ai.lastFaceMs = aiNow(frame);
  }
  if (aiNow(frame) - ai.stuckPauseAtMs > 2000) ai.stuck = false;
}

function detachOpposingRope(frame: NativeAiFrame, node: AiPoint) {
  const { worm, ai } = frame;
  if (aiRopeAttached(frame)) {
    const force = normalized(ropeForce(worm));
    if (len2(minus(plus(force, worm), node)) > len2(minus(worm, node))) {
      worm.rope = null;
      ai.ropeAttachedMs = 0;
    }
  }
}

function waitForReload(frame: NativeAiFrame, seeTarget: boolean) {
  const { worm, ai } = frame;
  if (
    ai.gameType === "rifles" &&
    ai.difficulty >= 2 &&
    worm.slots.filter((slot) => !slot.reloading).length <= 3 &&
    !seeTarget
  ) {
    const missing = ai.path.length - 1 - ai.currentNode!;
    if (missing >= 3) reloadAiWeapons(frame);
    if (missing >= 3 && missing <= 5) {
      if (ai.ropeAttachedMs >= 700) worm.rope = null;
      return true;
    }
  }
  return false;
}

function clearOverhead(frame: NativeAiFrame, node: AiPoint, material: number) {
  const { worm, controls } = frame;
  if (
    Math.abs(sub(node.x, worm.x)) <= 50 &&
    material & PX_DIRT &&
    node.y < worm.y
  ) {
    const clearing = findAiClearingWeapon(frame);
    if (clearing !== -1) {
      worm.weapon = clearing;
      controls.shoot = setAiAim(frame, node);
      if (controls.shoot) {
        controls.move = false;
        controls.jump = false;
      }
    } else {
      setAiAim(frame, node);
      jumpAi(frame);
      return true;
    }
  }
  return false;
}

function useRecoil(frame: NativeAiFrame, node: AiPoint) {
  const { worm, controls } = frame;
  for (const [index, slot] of worm.slots.entries()) {
    const weapon = weaponById(slot.weaponId);
    if (weapon && weapon.recoil < 0 && !slot.reloading) {
      worm.weapon = index;
      controls.shoot = setAiAim(frame, node);
      return !controls.shoot;
    }
  }
  return true;
}

function aimRope(frame: NativeAiFrame, node: AiPoint, seeTarget: boolean) {
  const { worm, ai } = frame;
  let fireRope = needsRope(frame, node, seeTarget);
  let stillAiming = false,
    ropeSpot = point(0, 0);
  if (fireRope) {
    fireRope = false;
    ropeSpot = bestAiRopeSpot(frame, node);
    const aimed = setAiAim(frame, ropeSpot);
    if (!aimed) stillAiming = true;
    if (aimed || !worm.onGround) {
      if (!worm.rope || (aiRopeAttached(frame) && ai.ropeAttachedMs > 500))
        fireRope = true;
      if (sub(worm.y, node.y) > 10) jumpAi(frame);
    }
  }
  return { fireRope, stillAiming, ropeSpot };
}

function needsRope(frame: NativeAiFrame, node: AiPoint, seeTarget: boolean) {
  const { worm, terrain, ai } = frame;
  const trace = traceLine(terrain, node, worm);
  const directPossible =
    f(trace.distance * trace.distance) > len2(minus(node, worm));
  let fireRope = clearOverhead(frame, node, trace.type);
  if (
    !fireRope &&
    !directPossible &&
    trace.type & PX_DIRT &&
    trace.distance < 10
  ) {
    if (
      node.y < worm.y &&
      sub(worm.y, node.y) >= 10 &&
      sub(worm.y, node.y) <= 30
    )
      jumpAi(frame);
  } else {
    fireRope = useRecoil(frame, node);
  }
  if (
    fireRope &&
    ai.gameType === "rifles" &&
    seeTarget &&
    len2(minus(worm, ai.targetPosition)) <= 3600
  )
    fireRope = false;
  return fireRope;
}

function traverseToNode(
  frame: NativeAiFrame,
  node: AiPoint,
  seeTarget: boolean,
) {
  const { worm, ai, controls } = frame;
  const { fireRope, stillAiming, ropeSpot } = aimRope(frame, node, seeTarget);
  if (fireRope) {
    shootRope(worm, faceDirection(worm));
    ai.ropeFlightMs = 0;
    ai.ropeAttachedMs = 0;
  } else {
    if (!seeTarget && !stillAiming) setAiAim(frame, node);
    if (sub(worm.y, node.y) <= 30 && sub(worm.y, node.y) > 10)
      if (!jumpAi(frame)) controls.move = true;
    if (
      stillAiming &&
      movingDisadvantages(frame, plus(worm, times(minus(ropeSpot, worm), 0.8)))
    ) {
      controls.move = false;
      return false;
    }
  }
  return true;
}

function detachLowRope(frame: NativeAiFrame, node: AiPoint) {
  const { worm } = frame;
  if (
    aiRopeAttached(frame) &&
    !worm.onGround &&
    worm.rope!.y > worm.y &&
    node.y < worm.y &&
    Math.abs(sub(worm.rope!.x, worm.x)) <= 50 &&
    worm.vy <= 0
  ) {
    // Source's local `CVec force` is zero. Positive Classic gravity makes its
    // time estimate infinite and the resulting velocity comparison negative.
    worm.rope = null;
  }
}

function trackProgress(frame: NativeAiFrame) {
  const { worm, controls, ai } = frame;
  if (
    Math.abs(sub(ai.stuckPosition.x, worm.x)) < 5 &&
    Math.abs(sub(ai.stuckPosition.y, worm.y)) < 5
  ) {
    ai.stuckMs += frame.deltaMs;
    if (seconds(ai.stuckMs) > 3) {
      jumpAi(frame);
      controls.move = true;
      controls.carve = true;
      ai.stuck = true;
      ai.stuckPauseAtMs = aiNow(frame);
      worm.aim = Math.max(
        -90,
        Math.min(60, sub(worm.aim, mul(100, seconds(frame.deltaMs)))),
      );
      if (ai.stuckMs >= 5000) {
        if (ai.currentNode! > 0) ai.currentNode = ai.currentNode! - 1;
        ai.stuckMs = 0;
      }
      createAiPath(frame);
      return;
    }
  } else {
    ai.stuck = false;
    ai.stuckMs = 0;
    ai.stuckPosition = point(worm.x, worm.y);
  }
  controls.move = Math.abs(sub(worm.x, ai.path[ai.currentNode!]!.x)) > 3;
}

export function moveAiToTarget(frame: NativeAiFrame): void {
  const { worm, ai, world, controls } = frame;
  if (
    ai.targetType === "none" ||
    (ai.targetType === "worm" &&
      !world.worms.some((entry) => entry.id === ai.targetWormId))
  ) {
    ai.mode = "think";
    return;
  }
  controls.move = false;
  controls.shoot = false;
  controls.jump = false;
  updateRopeTimers(frame);
  refreshTarget(frame);
  avoidNearbyWorms(frame);
  if (ai.stuck) return escapeStuckPosition(frame);
  const node = advancePath(frame);
  if (!node) {
    ai.mode = "think";
    simpleMoveAi(frame, ai.targetWormId !== null);
    return;
  }
  detachOpposingRope(frame, node);
  const seeTarget = !!(traceAiWeapon(frame, ai.targetPosition).type & PX_EMPTY);
  if (waitForReload(frame, seeTarget)) return;
  if (!traverseToNode(frame, node, seeTarget)) return;
  detachLowRope(frame, node);
  trackProgress(frame);
}
