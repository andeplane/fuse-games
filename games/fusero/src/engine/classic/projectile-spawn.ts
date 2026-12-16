/* LX56 projectile simulation — altered TypeScript port for Fusero.
 * Original merged ProjAction/CProjectile code by Albert Zeyer, 2009-05-22;
 * based on Jason Boettcher's work, enhanced by Dark Charlie and Albert Zeyer.
 * Code under LGPL. Upstream 0a20c6d0a10ed63b28a15f05c771913c294efbf6:
 * PhysicsLX56_Projectiles.cpp, CProjectile.cpp, CClient_Game.cpp and MathLib.cpp.
 */
import { CLASSIC_PROJECTILES } from "./catalog.js";
import type {
  ClassicWeapon,
  ClassicSpawn,
  ClassicTrail,
} from "./catalog-types.js";
import {
  MAX_CLASSIC_PROJECTILES,
  type CombatWorld,
  type CombatWorm,
  type ClassicProjectileState,
  type PreparedShot,
} from "./combat-types.js";
import { add, sub, mul, f } from "./physics-types.js";
import { fixedRandom, randomInt } from "./random.js";
import { atan2 } from "./math.js";
import {
  angleVector,
  calculateCheckSteps,
  effect,
  nextFixed,
  norm,
} from "./projectile-model.js";

export function activeProjectileSlots(
  world: CombatWorld,
): Map<number, ClassicProjectileState> {
  const slots = new Map<number, ClassicProjectileState>();
  world.projectiles.forEach((projectile) => {
    if (projectile.used) slots.set(projectile.slot, projectile);
  });
  return slots;
}

export interface ProjectileSpawn {
  descriptorId: number;
  owner: string;
  weaponId: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  randomIndex: number;
  spawnTimeMs?: number;
  ignoreOwnerBeforeMs?: number;
  rotation?: number;
  pool?: Map<number, ClassicProjectileState>;
}

/** Native FastVector has exactly 3000 reusable slots; exhausted shots fail to spawn in the original too. */
export function spawnClassicProjectile(
  world: CombatWorld,
  {
    descriptorId,
    owner,
    weaponId,
    x,
    y,
    vx,
    vy,
    randomIndex,
    spawnTimeMs = world.elapsedMs,
    ignoreOwnerBeforeMs = spawnTimeMs + 100,
    rotation = 0,
    pool,
  }: ProjectileSpawn,
): ClassicProjectileState | undefined {
  const d = CLASSIC_PROJECTILES[descriptorId];
  if (!d) throw new Error("Unknown Classic projectile descriptor");
  const occupied = pool ?? activeProjectileSlots(world);
  let slot = 0;
  while (slot < MAX_CLASSIC_PROJECTILES && occupied.get(slot)?.used) slot++;
  if (slot === MAX_CLASSIC_PROJECTILES) return;
  const index = ((randomIndex % 255) + 255) % 255;
  const p: ClassicProjectileState = {
    id: world.nextId++,
    slot,
    descriptorId,
    owner,
    weaponId,
    x: f(x),
    y: f(y),
    vx: f(vx),
    vy: f(vy),
    oldX: f(x),
    oldY: f(y),
    life: 0,
    extra: 0,
    randomIndex: index,
    timeVarRandom: fixedRandom(index),
    spawnTimeMs,
    lastSimulationMs: spawnTimeMs,
    ignoreOwnerBeforeMs,
    wallShootTime: 0,
    lastTrailMs: 0,
    rotation: f(rotation),
    frame: 0,
    frameDelta: true,
    firstBounce: true,
    minCheck: 0,
    maxCheck: 0,
    avgCheck: 0,
    checkSpeedLen: 0,
    collisionSide: 0,
    used: true,
  };
  // Spawn calculates the adaptive thresholds before its colour and wallshoot draws.
  calculateCheckSteps(p);
  // Even a one-colour pixel calls GetRandomInt(0) upstream, consuming the shared random stream.
  if (d.type === "pixel" && d.colors.length)
    randomInt(world, d.colors.length - 1);
  p.wallShootTime = add(0.011, f(nextFixed(p) / 1000));
  world.projectiles.push(p);
  occupied.set(slot, p);
  return p;
}

export function spawnShotProjectiles(
  world: CombatWorld,
  worm: CombatWorm,
  weapon: Extract<ClassicWeapon, { type: "projectile" }>,
  angle: number,
  shot?: PreparedShot,
): void {
  const originalVelocity = { x: shot?.vx ?? worm.vx, y: shot?.vy ?? worm.vy };
  const direction = angleVector(angle),
    x = add(shot?.x ?? worm.x, mul(direction.x, 8)),
    y = add(shot?.y ?? worm.y, mul(direction.y, 8));
  worm.vx = sub(worm.vx, mul(direction.x, weapon.recoil));
  worm.vy = sub(worm.vy, mul(direction.y, weapon.recoil));
  effect(world, "muzzle", worm.x, worm.y, 4, 80, {
    owner: worm.id,
    ...(weapon.useSound === 1 && weapon.sound ? { sound: weapon.sound } : {}),
  });
  let random = shot?.randomIndex ?? randomInt(world, 255);
  const d = CLASSIC_PROJECTILES[weapon.projectileId]!;
  const pool = activeProjectileSlots(world);
  for (let i = 0; i < weapon.amount; i++) {
    const spread = angleVector(
      add(angle, mul(fixedRandom(random), weapon.spread)),
    );
    let rotation = 0;
    if (d.type === "image" && d.rotating) {
      const increment = d.rotIncrement || 1;
      rotation =
        randomInt(world, Math.abs(Math.trunc(360 / increment))) * increment;
    }
    random = (random + 1) % 255;
    const variation = fixedRandom(random);
    const vx = add(
      add(
        mul(spread.x, weapon.speed),
        mul(mul(spread.x, weapon.speedVar), variation),
      ),
      originalVelocity.x,
    );
    const vy = add(
      add(
        mul(spread.y, weapon.speed),
        mul(mul(spread.y, weapon.speedVar), variation),
      ),
      originalVelocity.y,
    );
    random = (random * 5) % 255;
    spawnClassicProjectile(world, {
      descriptorId: weapon.projectileId,
      owner: worm.id,
      weaponId: weapon.id,
      x,
      y,
      vx,
      vy,
      randomIndex: random,
      spawnTimeMs: shot?.spawnTimeMs ?? world.elapsedMs,
      ignoreOwnerBeforeMs: world.elapsedMs + 100,
      rotation,
      pool,
    });
    random = (random + 1) % 255;
  }
}

export function spawnChildren(
  world: CombatWorld,
  parent: ClassicProjectileState,
  spawn: ClassicSpawn | ClassicTrail,
  trail: boolean,
  pool: Map<number, ClassicProjectileState>,
): void {
  const headingDirection = norm(parent.vx, parent.vy);
  let heading = add(
    f(-atan2(headingDirection.x, headingDirection.y) * (180 / Math.PI)),
    90,
  );
  heading = f(((heading % 360) + 360) % 360);
  for (let i = 0; i < spawn.amount; i++) {
    const useParent =
      trail &&
      "useParentVelocityForSpread" in spawn &&
      spawn.useParentVelocityForSpread === 1;
    const useAngle = "useAngle" in spawn && spawn.useAngle === 1;
    const angle = "angle" in spawn ? spawn.angle : 0;
    const spread = useParent
      ? { x: mul(parent.vx, 0.3), y: mul(parent.vy, 0.3) }
      : angleVector(
          add(
            add(angle, useAngle ? heading : 0),
            mul(nextFixed(parent), spawn.spread),
          ),
        );
    const variation = nextFixed(parent);
    const vx = add(
      mul(spread.x, spawn.speed),
      mul(mul(trail ? 1 : spread.x, spawn.speedVar), variation),
    );
    const vy = add(
      mul(spread.y, spawn.speed),
      mul(mul(trail ? 1 : spread.y, spawn.speedVar), variation),
    );
    // Non-shot fixedRandomIndex is parent.index+1; spawning does not itself consume that index.
    spawnClassicProjectile(world, {
      descriptorId: spawn.projectileId,
      owner: parent.owner,
      weaponId: parent.weaponId,
      x: parent.x,
      y: parent.y,
      vx,
      vy,
      randomIndex: parent.randomIndex + 1,
      spawnTimeMs: parent.lastSimulationMs,
      ignoreOwnerBeforeMs: parent.ignoreOwnerBeforeMs,
      rotation: 0,
      pool,
    });
  }
}
