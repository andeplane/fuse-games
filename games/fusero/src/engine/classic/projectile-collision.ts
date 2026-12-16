/* LX56 projectile simulation — altered TypeScript port for Fusero.
 * Original merged ProjAction/CProjectile code by Albert Zeyer, 2009-05-22;
 * based on Jason Boettcher's work, enhanced by Dark Charlie and Albert Zeyer.
 * Code under LGPL. Upstream 0a20c6d0a10ed63b28a15f05c771913c294efbf6:
 * PhysicsLX56_Projectiles.cpp, CProjectile.cpp, CClient_Game.cpp and MathLib.cpp.
 */
import type { ClassicProjectile } from "./catalog-types.js";
import type {
  CombatWorm,
  ClassicProjectileState,
  CombatPorts,
} from "./combat-types.js";
import { f, add, sub, mul, seconds, length2 } from "./physics-types.js";
import { recordedPosition } from "./history.js";
import {
  TOP,
  RIGHT,
  BOTTOM,
  LEFT,
  type Collision,
  type ProjectileOrigin,
  noCollision,
  hasCollision,
  norm,
  description,
  calculateCheckSteps,
} from "./projectile-model.js";

export function historicalPosition(
  worm: CombatWorm,
  timeMs: number,
  currentMs: number,
): { x: number; y: number } {
  return recordedPosition(
    worm.positionRecordings,
    Math.max(0, currentMs - timeMs),
  );
}
function wormCollision(
  p: ClassicProjectileState,
  x: number,
  y: number,
  worms: readonly CombatWorm[],
  currentMs: number,
): CombatWorm | null {
  const d = description(p),
    rx = Math.trunc(d.width / 2),
    ry = Math.trunc(d.height / 2);
  const radiusX = rx <= 2 ? 0 : rx,
    radiusY = ry <= 2 ? 0 : ry;
  const px = Math.trunc(x),
    py = Math.trunc(y);
  for (const worm of worms) {
    if (
      !worm.alive ||
      (worm.id === p.owner && p.ignoreOwnerBeforeMs > p.lastSimulationMs)
    )
      continue;
    const pos = historicalPosition(worm, p.lastSimulationMs, currentMs);
    const wx = Math.trunc(pos.x),
      wy = Math.trunc(pos.y);
    if (Math.abs(px - wx) < radiusX + 4 && Math.abs(py - wy) < radiusY + 4) {
      p.collisionSide = 0;
      if (px < wx - 2) p.collisionSide |= LEFT;
      else if (px > wx + 2) p.collisionSide |= RIGHT;
      if (py < wy - 2) p.collisionSide |= TOP;
      else if (py > wy + 2) p.collisionSide |= BOTTOM;
      return worm;
    }
  }
  return null;
}
function finalWormCheck(
  p: ClassicProjectileState,
  origin: ProjectileOrigin,
  worms: readonly CombatWorm[],
  ports: CombatPorts,
  current: Collision,
  currentMs: number,
): Collision {
  if (description(p).playerHit.name === "nothing") return current;
  const direction = norm(sub(p.x, origin.x), sub(p.y, origin.y));
  const length = Math.min(direction.length, ports.width + ports.height);
  for (let distance = 0; distance <= length; distance = add(distance, 2)) {
    const x = add(origin.x, mul(direction.x, distance)),
      y = add(origin.y, mul(direction.y, distance));
    const worm = wormCollision(p, x, y, worms, currentMs);
    if (worm) {
      if (description(p).playerHit.name !== "gothrough") {
        p.x = x;
        p.y = y;
        p.oldX = x;
        p.oldY = y;
        p.vx = origin.vx;
        p.vy = origin.vy;
      }
      return { worm, terrain: false, border: false, onlyDirt: false };
    }
  }
  return current;
}
interface TerrainCollision {
  left: number;
  right: number;
  top: number;
  bottom: number;
  collided: boolean;
  onlyDirt: boolean;
}
function terrainCollision(
  p: ClassicProjectileState,
  ports: CombatPorts,
): TerrainCollision {
  const d = description(p),
    rx = Math.trunc(d.width / 2),
    ry = Math.trunc(d.height / 2),
    px = Math.trunc(p.x),
    py = Math.trunc(p.y);
  const c: TerrainCollision = {
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    collided: false,
    onlyDirt: true,
  };
  for (let y = py - ry; y <= py + ry; y++)
    for (let x = px - rx; x <= px + rx; x++) {
      const material = ports.material(x, y);
      if (material.particlePass) continue;
      if (y < py) c.top++;
      else if (y > py) c.bottom++;
      if (x < px) c.left++;
      else if (x > px) c.right++;
      if (!material.destroyable) c.onlyDirt = false;
      c.collided = true;
    }
  return c;
}
function horizontalContactSides(c: TerrainCollision, velocity: number): number {
  let sides = 0;
  if ((c.left > c.right || c.left > 2) && c.left > 1 && velocity <= 0)
    sides |= LEFT;
  if ((c.right > c.left || c.right > 2) && c.right > 1 && velocity >= 0)
    sides |= RIGHT;
  return sides;
}

function verticalContactSides(c: TerrainCollision, velocity: number): number {
  let sides = 0;
  if (c.top > 1 && velocity <= 0) sides |= TOP;
  if (c.bottom > 1 && velocity >= 0) sides |= BOTTOM;
  return sides;
}

function frame(
  p: ClassicProjectileState,
  dt: number,
  worms: readonly CombatWorm[],
  ports: CombatPorts,
  currentMs: number,
): Collision {
  const d = description(p),
    gravity = d.customGravity ? (d.gravity ?? 0) : 100;
  p.vy = add(p.vy, mul(gravity, dt));
  const origin = { x: p.x, y: p.y, vx: p.vx, vy: p.vy };
  const contact = moveAgainstTerrain(p, origin, dt, d, ports);
  return finalWormCheck(p, origin, worms, ports, contact, currentMs);
}

function rewindToSafePosition(
  p: ClassicProjectileState,
  origin: ProjectileOrigin,
): void {
  p.x = p.oldX;
  p.y = p.oldY;
  p.vx = origin.vx;
  p.vy = origin.vy;
}

function checkMapEdges(
  p: ClassicProjectileState,
  d: ClassicProjectile,
  ports: CombatPorts,
) {
  const px = Math.trunc(p.x),
    py = Math.trunc(p.y),
    rx = Math.trunc(d.width / 2),
    ry = Math.trunc(d.height / 2);
  p.collisionSide = 0;
  if (px < 0 || px - rx < 0) p.collisionSide |= LEFT;
  if (px >= ports.width || px + rx >= ports.width) p.collisionSide |= RIGHT;
  if (py < 0 || py - ry < 0) p.collisionSide |= TOP;
  if (py >= ports.height || py + ry >= ports.height) p.collisionSide |= BOTTOM;
}

function moveAgainstTerrain(
  p: ClassicProjectileState,
  origin: ProjectileOrigin,
  dt: number,
  d: ClassicProjectile,
  ports: CombatPorts,
): Collision {
  p.x = add(p.x, mul(p.vx, dt));
  p.y = add(p.y, mul(p.vy, dt));
  if (
    Math.trunc(length2(sub(p.oldX, p.x), sub(p.oldY, p.y))) <
    p.minCheck * p.minCheck
  )
    return noCollision();
  checkMapEdges(p, d, ports);
  if (p.collisionSide) {
    rewindToSafePosition(p, origin);
    return { worm: null, terrain: true, border: true, onlyDirt: false };
  }
  if (p.lastSimulationMs <= p.spawnTimeMs + p.wallShootTime * 1000)
    return noCollision();
  const c = terrainCollision(p, ports);
  if (!c.collided || d.hit.name === "gothrough") {
    if (c.collided) {
      p.x = add(origin.x, mul(p.vx, dt));
      p.y = add(origin.y, mul(p.vy, dt));
    }
    p.oldX = p.x;
    p.oldY = p.y;
    return noCollision();
  }
  switch (d.hit.name) {
    case "bounce":
    case "nothing":
      resolveSolidContact(p, origin, dt, c, d.hit.name === "bounce");
      break;
    default:
      // LX56 explodes inside dirt.
      if (d.hit.name !== "explode" || !c.onlyDirt)
        rewindToSafePosition(p, origin);
  }
  return { worm: null, terrain: true, border: false, onlyDirt: c.onlyDirt };
}

function resolveSolidContact(
  p: ClassicProjectileState,
  origin: ProjectileOrigin,
  dt: number,
  contact: TerrainCollision,
  bounce: boolean,
): void {
  if (!bounce) {
    p.x = add(origin.x, mul(mul(p.vx, dt), 0.5));
    p.y = add(origin.y, mul(mul(p.vy, dt), 0.5));
    p.oldX = p.x;
    p.oldY = p.y;
  }
  const vx = Math.trunc(p.vx);
  const vy = Math.trunc(p.vy);
  const horizontal = horizontalContactSides(contact, vx);
  const vertical = verticalContactSides(contact, vy);
  // A velocity truncated to zero still rewinds a bounce, but adds no side bit.
  if (bounce && horizontal) p.x = origin.x;
  if (bounce && vertical) p.y = origin.y;
  if (vx) p.collisionSide |= horizontal;
  if (vy) p.collisionSide |= vertical;
  if (Math.abs(vx) < 2) p.vx = 0;
  if (Math.abs(vy) < 2) p.vy = 0;
}

export function moveProjectile(
  p: ClassicProjectileState,
  dt: number,
  worms: readonly CombatWorm[],
  ports: CombatPorts,
  currentMs: number,
  dtMs: number,
): Collision {
  const d = description(p);
  if (
    Math.trunc(d.dampening) === 1 &&
    (d.hit.name !== "bounce" || Math.trunc(d.hit.bounceCoeff) === 1)
  ) {
    const len = Math.trunc(length2(p.vx, p.vy));
    if (Math.abs(len - p.checkSpeedLen) > 50000) calculateCheckSteps(p);
  }
  if (d.dampening !== 1) {
    const damping =
      dt === seconds(11)
        ? d.dampening
        : f(Math.pow(d.dampening, f(Math.abs(dt) / seconds(11))));
    p.vx = mul(p.vx, damping);
    p.vy = mul(p.vy, damping);
  }
  const speed2 = length2(p.vx, p.vy);
  if (Math.trunc(mul(mul(speed2, dt), dt)) <= p.maxCheck * p.maxCheck)
    return frame(p, dt, worms, ports, currentMs);
  const check = Math.max(f(p.avgCheck / f(Math.sqrt(speed2))), f(0.001));
  // TimeDiff(float seconds) truncates to Uint64 milliseconds, rather than retaining fractional substeps.
  const checkMs = Math.trunc(mul(check, 1000));
  if (checkMs < dtMs) {
    for (let time = 0; time < dtMs; time += checkMs) {
      const hit = frame(
        p,
        seconds(Math.min(checkMs, dtMs - time)),
        worms,
        ports,
        currentMs,
      );
      if (hasCollision(hit)) return hit;
    }
    return noCollision();
  }
  return frame(p, dt, worms, ports, currentMs);
}
