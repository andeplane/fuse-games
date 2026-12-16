/* Altered Classic port of OpenLieroX CWormBot.cpp:1776–2633,2695–2809,
 * CProjectile.cpp:173–226 and MathLib.cpp:204–222.
 * Pinned 0a20c6d0a10ed63b28a15f05c771913c294efbf6. LGPL.
 * Jason Boettcher, Dark Charlie, Albert Zeyer and contributors.
 */
import { CLASSIC_PROJECTILES, type ClassicProjectile } from "./catalog.js";
import { aiNow, type NativeAiFrame } from "./ai-state.js";
import { AI_D2R, AI_R2D } from "./ai-targeting.js";
import { currentWeapon } from "./ai-loadout.js";
import { f, add, sub, mul } from "./physics-types.js";
import { atan2, cos, sin } from "./math.js";
import { randomSigned } from "./random.js";
import {
  aiAreaFree,
  len2,
  len,
  minus,
  normalized,
  PX_EMPTY,
  plus,
  point,
  times,
  PX_DIRT,
  PX_ROCK,
  type AiPoint,
  type AiTerrain,
} from "./ai-geometry.js";

/** traceWeaponLine has its own forward fraction and thin-wall stepping, unlike CWorm::traceLine. */
export function traceAiWeapon(
  frame: NativeAiFrame,
  target: AiPoint,
): { distance: number; fraction: number; type: number } {
  let pos = point(frame.worm.x, frame.worm.y);
  const delta = minus(target, pos),
    total = Math.trunc(len(delta)),
    dir = normalized(delta);
  const weapon = currentWeapon(frame);
  if (!weapon) return { distance: 0, fraction: 0, type: PX_EMPTY };
  let first = 7,
    divisions = 5;
  if (weapon.type === "beam") {
    first = 1;
    divisions = 1;
  } else if (frame.ai.gameType === "rifles") {
    first = 10;
    divisions = 6;
  } else if (frame.ai.gameType === "100lt") {
    first = 6;
    divisions = 3;
  }
  first = Math.max(first + 5, 1);
  divisions = Math.max(1, Math.min(divisions, total));
  let step = first,
    i = 0;
  for (; i < total; i += step) {
    const flag = frame.terrain.flag(pos.x, pos.y);
    if (i > first) step = divisions;
    if (flag & (PX_DIRT | PX_ROCK))
      return {
        distance: i,
        fraction: total ? f(f(i) / f(total)) : 0,
        type: flag,
      };
    pos = plus(pos, times(dir, step));
  }
  return {
    distance: total,
    fraction: total ? f(f(i) / f(total)) : 0,
    type: PX_EMPTY,
  };
}

export function aiRockBetween(
  terrain: AiTerrain,
  from: AiPoint,
  to: AiPoint,
): number {
  let pos = { ...from },
    count = 0;
  const delta = minus(to, pos),
    total = Math.trunc(len(delta)),
    dir = normalized(delta);
  for (let i = 0; i < total; i += 4) {
    if (terrain.flag(pos.x, pos.y) & PX_ROCK) count++;
    pos = plus(pos, times(dir, 4));
  }
  return count;
}

/** Legacy ballistic validity calculation; its returned angle is not applied by AI_Shoot. */
export function aiAimingAngle(
  speed: number,
  gravity: number,
  x: number,
  rawY: number,
): { good: boolean; angle: number } {
  const v2 = mul(speed, speed),
    x2 = mul(x, x),
    g2 = mul(gravity, gravity),
    y2 = mul(rawY, rawY);
  let y = rawY;
  if (Math.abs(y) < 3 && y <= 0) y = -y;
  const tmp1 = f(
    Math.abs(
      add(sub(mul(mul(mul(-2, v2), y), gravity), mul(g2, x2)), mul(v2, v2)),
    ),
  );
  const root1 = f(Math.sqrt(tmp1));
  const tmp2 = add(
    add(mul(-x2, root1), mul(mul(x2, y), gravity)),
    mul(v2, add(x2, mul(2, y2))),
  );
  if (tmp2 < 0) return { good: false, angle: 0 };
  const tmp3 = add(sub(root1, mul(y, gravity)), v2);
  if (tmp3 <= 0 || x === 0) return { good: false, angle: 60 };
  const ratio = f(f(Math.sqrt(tmp2)) / mul(x, f(Math.sqrt(tmp3))));
  let angle = f(atan2(ratio, 1));
  if (x < 0) angle = -angle;
  if (y > 0) angle = -angle;
  angle = mul(angle, AI_R2D);
  if (angle > 60) return { good: false, angle: 60 };
  if (angle < -90) return { good: false, angle: -90 };
  return { good: true, angle };
}

/** Source tangent parabola, including the legacy D2R conversion constant. */
export function aiParabola(
  from: AiPoint,
  angle: number,
  to: AiPoint,
): { a: number; b: number; c: number } {
  const p = from.x,
    r = from.y,
    s = to.x,
    t = to.y;
  const cosine = f(cos(angle)),
    sine = f(sin(angle));
  const denominator = mul(mul(sub(p, s), sub(p, s)), cosine);
  if (denominator === 0) return { a: 0, b: 0, c: 0 };
  const a = f(-add(mul(sub(r, t), cosine), mul(sub(s, p), sine)) / denominator);
  const b = f(
    add(
      mul(mul(mul(2, p), sub(r, t)), cosine),
      mul(mul(add(p, s), sub(s, p)), sine),
    ) / denominator,
  );
  const c = f(
    add(
      mul(
        add(
          sub(mul(mul(p, p), t), mul(mul(mul(2, p), r), s)),
          mul(mul(r, s), s),
        ),
        cosine,
      ),
      mul(mul(mul(p, s), sub(p, s)), sine),
    ) / denominator,
  );
  return { a, b, c };
}

function trajectoryCollision(
  terrain: AiTerrain,
  projectile: ClassicProjectile,
  dt: number,
  position: AiPoint,
  velocity: AiPoint,
): boolean {
  const width = projectile.type === "pixel" ? 1 : 2;
  if (len2(times(velocity, dt)) > 4 * width * width + 4 * width + 1) {
    dt = mul(dt, 0.5);
    if (trajectoryCollision(terrain, projectile, dt, position, velocity))
      return true;
    return trajectoryCollision(
      terrain,
      projectile,
      dt,
      plus(position, times(velocity, dt)),
      velocity,
    );
  }
  const pos = plus(position, times(velocity, dt)),
    px = Math.trunc(pos.x),
    py = Math.trunc(pos.y);
  if (
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    px - width < 0 ||
    py - width < 0 ||
    px + width >= terrain.width ||
    py + width >= terrain.height
  )
    return true;
  return !aiAreaFree(
    terrain,
    { x1: px - width, y1: py - width, x2: px + width + 1, y2: py + width + 1 },
    PX_DIRT | PX_ROCK,
  );
}

/** Native gravity/speed noise consumes shared RNG although those two perturbed values are unused afterwards. */
export function aiWeaponCanHit(
  frame: NativeAiFrame,
  targetPosition: AiPoint,
): boolean {
  const { ai, shared, world, worm } = frame;
  if (ai.targetWormId === null) return false;
  const weapon = currentWeapon(frame);
  if (weapon?.type !== "projectile") return false;
  const projectile = CLASSIC_PROJECTILES[weapon.projectileId]!;
  let target = { ...targetPosition };
  if (ai.difficulty < 3) {
    if (aiNow(frame) - shared.trajectoryNoiseAtMs > 500) {
      for (let i = 0; i < 4; i++)
        shared.trajectoryNoise[i] = randomSigned(world);
      shared.trajectoryNoiseAtMs = aiNow(frame);
    }
    const spread = f((3 - ai.difficulty) / 3);
    target = point(
      add(target.x, mul(mul(shared.trajectoryNoise[2], spread), 50)),
      add(target.y, mul(mul(shared.trajectoryNoise[3], spread), 50)),
    );
  }
  let from = point(worm.x, worm.y),
    to = target,
    xVelocity = 1;
  if (from.x > to.x) {
    from = target;
    to = point(worm.x, worm.y);
    xVelocity = -1;
  } else if (from.x === to.x) return true;
  let alpha = mul(worm.aim, AI_D2R);
  if (target.y > worm.y) alpha = -alpha;
  const p = aiParabola(worm, alpha, target);
  if (p.a > f(0.1)) return false;
  const yAt = (x: number) => add(add(mul(mul(p.a, x), x), mul(p.b, x)), p.c);
  let lastY = yAt(add(from.x, 5));
  for (let x = add(from.x, 5); x < to.x; x = add(x, 1)) {
    const y = yAt(x);
    if (
      trajectoryCollision(
        frame.terrain,
        projectile,
        1,
        point(x, y),
        point(xVelocity, sub(y, lastY)),
      )
    )
      return false;
    lastY = y;
  }
  return true;
}
