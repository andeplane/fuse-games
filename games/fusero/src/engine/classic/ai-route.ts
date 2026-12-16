/* Altered Classic DeathMatch port of CWormBot.cpp:2869–2983,3200–3942,3951–4034.
 * OpenLieroX 0a20c6d0a10ed63b28a15f05c771913c294efbf6. LGPL.
 * Jason Boettcher, Dark Charlie, Albert Zeyer and contributors.
 */
import { aiNow, type NativeAiFrame } from "./ai-state.js";
import { aiTargetPosition } from "./ai-targeting.js";
import { requestAiSearch, MAX_AI_PATH_NODES } from "./ai-path.js";
import { CLASSIC_PROJECTILES, weaponById } from "./catalog.js";
import { cos, sin } from "./math.js";
import { checkOnGround } from "./physics.js";
import { add, f, mul, sub } from "./physics-types.js";
import {
  aiAreaFree,
  len2,
  minus,
  outsideTerrain,
  point,
  traceLine,
  traceWorm,
  PX_DIRT,
  PX_ROCK,
  type AiPoint,
  type AiTerrain,
} from "./ai-geometry.js";

export function aiIsInAir(terrain: AiTerrain, pos: AiPoint, area = 1): boolean {
  if (outsideTerrain(terrain, pos)) return false;
  const width = area * 15,
    x = Math.trunc(pos.x) - Math.trunc(width / 2),
    y = Math.trunc(pos.y) - Math.trunc(width / 2);
  return aiAreaFree(
    terrain,
    { x1: x, y1: y, x2: x + width, y2: y + width },
    PX_DIRT | PX_ROCK,
  );
}

function shotAngles(frame: NativeAiFrame, enemy: NativeAiFrame["worm"]) {
  let straight = false,
    falling = false;
  for (const slot of frame.worm.slots) {
    const weapon = weaponById(slot.weaponId);
    if (weapon?.type !== "projectile") continue;
    const projectile = CLASSIC_PROJECTILES[weapon.projectileId]!;
    const gravity = projectile.customGravity ? f(projectile.gravity!) : 100;
    if (gravity >= 5) falling = true;
    else if (gravity >= -5) straight = true;
  }
  const pi = f(Math.PI);
  let lower = 0,
    upper = 0;
  if (falling || (straight && checkOnGround(enemy, frame.physicsTerrain))) {
    lower = f(pi / 2);
    upper = f(mul(3, pi) / 2);
  } else if (straight) upper = mul(2, pi);
  else {
    lower = f(-pi / 2);
    upper = f(pi / 2);
  }
  return { lower, upper };
}

export function findAiShootingSpot(frame: NativeAiFrame): AiPoint {
  const enemy = frame.world.worms.find(
    (entry) => entry.id === frame.ai.targetWormId,
  );
  if (!enemy) return point(0, 0);
  const { lower, upper } = shotAngles(frame, enemy);
  for (let angle = lower; angle <= upper; angle = add(angle, 0.3)) {
    const pos = point(
      add(mul(40, f(sin(angle))), enemy.x),
      add(mul(40, f(cos(angle))), enemy.y),
    );
    if (
      aiIsInAir(frame.terrain, pos) &&
      traceLine(frame.terrain, pos, enemy).distance >= 40
    )
      return pos;
  }
  return horizontalOpening(frame, enemy);
}

function horizontalOpening(frame: NativeAiFrame, enemy: AiPoint) {
  let pos = point(enemy.x, enemy.y);
  for (let i = 0; i < 10; i++) {
    pos.x = add(pos.x, 5);
    if (!traceWorm(frame.terrain, pos, enemy).clear) {
      pos.x = sub(pos.x, 5);
      if (Math.abs(sub(enemy.x, pos.x)) >= 15) return pos;
    }
  }
  pos = point(enemy.x, enemy.y);
  for (let i = 0; i < 10; i++) {
    pos.x = sub(pos.x, 5);
    if (!traceWorm(frame.terrain, pos, enemy).clear) {
      // Source subtracts a second time here, rather than undoing the first subtraction.
      pos.x = sub(pos.x, 5);
      if (Math.abs(sub(enemy.x, pos.x)) >= 15) return pos;
    }
  }
  return pos;
}

function reusePath(
  frame: NativeAiFrame,
  target: AiPoint,
  restart: (forced: boolean) => void,
) {
  const { ai, worm, terrain } = frame;
  const last = ai.path.at(-1);
  if (last && traceWorm(terrain, last, target).clear) {
    for (let i = 0; i < ai.path.length; i++)
      if (traceWorm(terrain, ai.path[i]!, worm).clear) {
        if (ai.path.length >= MAX_AI_PATH_NODES) {
          restart(false);
          return false;
        }
        ai.currentNode = i;
        ai.path.push({ ...target });
        return true;
      }
  }
  if (aiNow(frame) - ai.lastPathCreatedMs <= 500) return ai.path.length > 0;
  restart(false);
  return false;
}

function shouldRestartSearch(frame: NativeAiFrame, target: AiPoint) {
  const { ai, worm, terrain } = frame;
  return (
    !ai.search.pendingRestart &&
    (aiNow(frame) - ai.searchStartedAtMs >= 5000 ||
      !traceWorm(terrain, worm, ai.search.start).clear ||
      !traceWorm(terrain, target, ai.search.target).clear)
  );
}

/** AI_CreatePath preserves the old usable path until the scheduled search publishes a replacement. */
export function createAiPath(
  frame: NativeAiFrame,
  forceBreak = false,
): boolean {
  const { ai, worm } = frame;
  let target = aiTargetPosition(frame);
  if (ai.targetType === "worm" && ai.targetWormId !== null)
    target = findAiShootingSpot(frame);
  const restart = (forced: boolean) => {
    ai.pathFinished = false;
    ai.searchStartedAtMs = aiNow(frame);
    requestAiSearch(ai.search, worm, target, aiNow(frame), forced);
  };
  if (forceBreak) {
    restart(true);
    return false;
  }
  if (!ai.pathFinished) {
    if (ai.search.status === "searching") {
      if (shouldRestartSearch(frame, target)) restart(true);
      return false;
    }
    ai.pathFinished = true;
    if (ai.search.status === "found" && ai.search.result.length) {
      ai.path = ai.search.result.map((p) => ({ ...p }));
      ai.currentNode = 0;
      ai.lastPathCreatedMs = aiNow(frame);
      return true;
    }
  }
  return reusePath(frame, target, restart);
}

/** Follow the farthest visible node, backtracking only after the native delay. */
export function advancePath(frame: NativeAiFrame) {
  const { worm, ai, terrain } = frame;
  if (!ai.path.length || ai.currentNode === null) return;
  if (
    len2(minus(ai.path[ai.currentNode]!, worm)) <= 100 &&
    ai.currentNode + 1 < ai.path.length
  )
    ai.currentNode++;
  let newNode = false;
  for (let i = ai.currentNode + 1; i < ai.path.length; i++)
    if (traceWorm(terrain, ai.path[i]!, worm).clear) {
      ai.currentNode = i;
      newNode = true;
    }
  if (!newNode && aiNow(frame) - ai.lastGoBackMs >= 1000) {
    for (let i = ai.currentNode; i >= 0; i--)
      if (traceWorm(terrain, ai.path[i]!, worm).clear) {
        if (ai.currentNode !== i) {
          ai.currentNode = i;
          ai.lastGoBackMs = aiNow(frame);
        }
        break;
      }
  }
  return ai.path[ai.currentNode]!;
}
