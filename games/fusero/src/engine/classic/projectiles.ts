/* LX56 projectile simulation — altered TypeScript port for Fusero.
 * Original merged ProjAction/CProjectile code by Albert Zeyer, 2009-05-22;
 * based on Jason Boettcher's work, enhanced by Dark Charlie and Albert Zeyer.
 * Code under LGPL. Upstream 0a20c6d0a10ed63b28a15f05c771913c294efbf6:
 * PhysicsLX56_Projectiles.cpp, CProjectile.cpp, CClient_Game.cpp and MathLib.cpp.
 */
import type { ClassicAction, ClassicProjectile } from "./catalog-types.js";
import {
  MAX_CLASSIC_PROJECTILES,
  type ClassicProjectileState,
  type CombatWorld,
  type CombatWorm,
  type CombatPorts,
} from "./combat-types.js";
import { f, add, mul, seconds } from "./physics-types.js";
import {
  description,
  effect,
  type ProjectileStep,
} from "./projectile-model.js";
import { activeProjectileSlots } from "./projectile-spawn.js";
import { moveProjectile } from "./projectile-collision.js";
import {
  type Actions,
  applyAction,
  finishProjectileActions,
} from "./projectile-impact.js";

export { angleVector } from "./projectile-model.js";
export {
  spawnShotProjectiles,
  spawnClassicProjectile,
} from "./projectile-spawn.js";
export { fireBeam } from "./projectile-impact.js";

function nativeActionExists(action: ClassicAction | undefined): boolean {
  return !!action && action.name !== "nothing";
}

/** Advances the sprite clock and reports when a one-shot animation has ended. */
function advanceProjectileImage(
  projectile: ClassicProjectileState,
  image: Extract<ClassicProjectile, { type: "image" }>,
  dt: number,
): boolean {
  if (image.rotating)
    projectile.rotation = f(
      ((add(projectile.rotation, mul(image.rotSpeed, dt)) % 360) + 360) % 360,
    );
  if (!image.animating) return false;
  projectile.frame = add(
    projectile.frame,
    mul(image.animRate ?? 0, projectile.frameDelta ? dt : -dt),
  );
  const frames = image.bitmap?.frameCount ?? 1;
  if (projectile.frame >= frames) {
    if (image.animType === 0) return true;
    if (image.animType === 1) projectile.frame = 0;
    else {
      projectile.frameDelta = !projectile.frameDelta;
      projectile.frame = f(frames - 1);
    }
  } else if (projectile.frame < 0 && image.animType === 2) {
    projectile.frameDelta = !projectile.frameDelta;
    projectile.frame = 0;
  }
  return false;
}

function doFrame(
  step: ProjectileStep,
  p: ClassicProjectileState,
  dtMs: number,
  pool: Map<number, ClassicProjectileState>,
): void {
  const { world, worms, ports, dt } = step;
  const d = description(p),
    info: Actions = {
      explode: false,
      damage: 0,
      timer: false,
      dirt: false,
      green: false,
      remove: false,
      spawn: false,
      trail: false,
    };
  if (
    d.timerTime > 0 &&
    add(d.timerTime, mul(d.timerVar, p.timeVarRandom)) < p.life &&
    d.timer
  )
    applyAction(step, p, d.timer, null, true, info);
  const collision = moveProjectile(p, dt, worms, ports, world.elapsedMs, dtMs);
  p.life = add(p.life, dt);
  p.extra = add(p.extra, dt);
  if (d.type === "image" && advanceProjectileImage(p, d, dt))
    info.remove = true;
  info.trail = advanceProjectileTrail(world, p, d);
  if (collision.terrain) applyAction(step, p, d.hit, collision, false, info);
  if (collision.worm && !info.explode)
    applyAction(step, p, d.playerHit, collision, false, info);
  finishProjectileActions(step, p, d, info, pool);
  if (info.remove || !hasFutureAction(d)) p.used = false;
}

function hasFutureAction(d: ClassicProjectile): boolean {
  return (
    nativeActionExists(d.hit) ||
    nativeActionExists(d.playerHit) ||
    nativeActionExists(d.timer) ||
    (d.type === "image" && !!d.animating && d.animType === 0)
  );
}

const visualTrails = {
  1: { kind: "smoke", interval: f(0.075), radius: 3 },
  2: { kind: "chemical-smoke", interval: f(0.075), radius: 3 },
  3: { kind: "doomsday", interval: f(0.05), radius: 3 },
  4: { kind: "explosion", interval: f(0.05), radius: 10 },
} as const;

/** Emit a visual trail now, or schedule a projectile trail after impact actions. */
function advanceProjectileTrail(
  world: CombatWorld,
  p: ClassicProjectileState,
  d: ClassicProjectile,
): boolean {
  if (d.trailType === 5) {
    if (!d.trail || !(p.lastSimulationMs > p.lastTrailMs)) return false;
    p.lastTrailMs = p.lastSimulationMs + d.trail.delayMs;
    return true;
  }
  if (d.trailType === 0) return false;
  const trail = visualTrails[d.trailType];
  if (trail && p.extra >= trail.interval) {
    p.extra = 0;
    effect(world, trail.kind, p.x, p.y, trail.radius, 75);
  }
  return false;
}

/** Physics catches up each pool slot in native allocation order, including child spawns into later free slots. */
export function stepProjectiles(
  world: CombatWorld,
  worms: readonly CombatWorm[],
  ports: CombatPorts,
  dtMs = 11,
): void {
  const pool = activeProjectileSlots(world);
  const step: ProjectileStep = { world, worms, ports, dt: seconds(dtMs) };
  for (let slot = 0; slot < MAX_CLASSIC_PROJECTILES; slot++) {
    const p = pool.get(slot);
    if (!p?.used) continue;
    while (p.used && p.lastSimulationMs + dtMs <= world.elapsedMs) {
      p.lastSimulationMs += dtMs;
      doFrame(step, p, dtMs, pool);
    }
  }
  world.projectiles = world.projectiles.filter((p) => p.used);
}
