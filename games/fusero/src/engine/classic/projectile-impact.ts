/* LX56 projectile simulation — altered TypeScript port for Fusero.
 * Original merged ProjAction/CProjectile code by Albert Zeyer, 2009-05-22;
 * based on Jason Boettcher's work, enhanced by Dark Charlie and Albert Zeyer.
 * Code under LGPL. Upstream 0a20c6d0a10ed63b28a15f05c771913c294efbf6:
 * PhysicsLX56_Projectiles.cpp, CProjectile.cpp, CClient_Game.cpp and MathLib.cpp.
 */
import type {
  ClassicAction,
  ClassicProjectile,
  ClassicWeapon,
} from "./catalog-types.js";
import type {
  CombatWorld,
  CombatPorts,
  CombatWorm,
  ClassicProjectileState,
  CombatEffect,
} from "./combat-types.js";
import { add, mul, sub, length2 } from "./physics-types.js";
import {
  TOP,
  RIGHT,
  BOTTOM,
  LEFT,
  type Collision,
  type ProjectileStep,
  effect,
  angleVector,
  norm,
} from "./projectile-model.js";
import { spawnChildren } from "./projectile-spawn.js";
import { historicalPosition } from "./projectile-collision.js";

export interface Actions {
  explode: boolean;
  damage: number;
  timer: boolean;
  dirt: boolean;
  green: boolean;
  remove: boolean;
  spawn: boolean;
  trail: boolean;
  sound?: string;
}
function explosion(
  world: CombatWorld,
  p: ClassicProjectileState,
  damage: number,
  ports: CombatPorts,
  worms: readonly CombatWorm[],
): CombatEffect | undefined {
  return explosionAt(
    world,
    p.x,
    p.y,
    damage,
    p.owner,
    p.lastSimulationMs,
    ports,
    worms,
  );
}
function explosionAt(
  world: CombatWorld,
  x: number,
  y: number,
  damage: number,
  owner: string,
  timeMs: number,
  ports: CombatPorts,
  worms: readonly CombatWorm[],
): CombatEffect | undefined {
  if (damage === -1) return;
  const bonusCount = ports.explodeBonuses?.(x, y) ?? 0;
  for (let i = 0; i < bonusCount; i++)
    explosionAt(world, x, y, 15, owner, timeMs, ports, worms);
  const removed = ports.carveHole(Math.trunc(damage), x, y);
  ports.onDirtRemoved?.(owner, removed);
  const visual = effect(
    world,
    "explosion",
    x,
    y,
    damage > 5 ? Math.trunc(damage) : 8,
    120,
    { owner },
  );
  for (const worm of worms)
    if (worm.alive) {
      const position = historicalPosition(worm, timeMs, world.elapsedMs);
      if (length2(sub(x, position.x), sub(y, position.y)) <= 25)
        ports.injure(worm.id, damage, owner);
    }
  return visual;
}
function bounce(p: ClassicProjectileState, coefficient: number): void {
  // Native horizontal reflection takes priority at corners.
  if (p.collisionSide & (LEFT | RIGHT)) {
    p.vx = mul(p.vx, -coefficient);
    p.vy = mul(p.vy, coefficient);
  } else if (p.collisionSide & (TOP | BOTTOM)) {
    p.vx = mul(p.vx, coefficient);
    p.vy = mul(p.vy, -coefficient);
  } else {
    p.vx = mul(p.vx, 1);
    p.vy = mul(p.vy, 1);
  }
}

interface Impact {
  step: ProjectileStep;
  p: ClassicProjectileState;
  action: ClassicAction;
  collision: Collision | null;
  timer: boolean;
  info: Actions;
}

function recordBlast(
  action: Extract<ClassicAction, { name: "explode" }>,
  timer: boolean,
  info: Actions,
) {
  info.explode = true;
  info.damage = action.damage;
  if (timer) info.timer = true;
  if (action.useSound === 1 && action.sound) info.sound = action.sound;
}

function reactToImpact({ step, p, action, collision, timer, info }: Impact) {
  const { world, worms, ports } = step;
  let push = true,
    spawn = action.projectiles === 1;
  switch (action.name) {
    case "explode":
      recordBlast(action, timer, info);
      break;
    case "bounce":
      if (timer) spawn = false;
      else {
        push = false;
        bounce(p, action.bounceCoeff);
        if ((action.bounceExplode ?? 0) > 0)
          explosion(world, p, action.bounceExplode!, ports, worms);
      }
      break;
    case "carve":
      if (timer || collision?.terrain) {
        const removed = ports.carveHole(action.damage, p.x, p.y);
        ports.onDirtRemoved?.(p.owner, removed);
        info.remove = true;
      }
      break;
    case "dirt":
      info.dirt = true;
      break;
    case "greendirt":
      info.green = true;
      break;
    case "disappear2":
      info.remove = true;
      break;
    case "injure":
    case "disappear":
    case "gothrough":
    case "nothing":
      return reactToContact({ step, p, action, collision, timer, info });
  }

  return { push, spawn };
}

function reactToContact({ step, p, action, collision, timer, info }: Impact) {
  const spawn = action.projectiles === 1;
  if (action.name === "injure" && collision?.worm) {
    info.remove = true;
    step.ports.injure(collision.worm.id, action.damage, p.owner);
    return { push: true, spawn };
  }
  if (action.name === "disappear" && collision?.worm)
    return { push: true, spawn };
  if (collision?.border) info.remove = true;
  return { push: false, spawn: spawn && !timer };
}

export function applyAction(
  step: ProjectileStep,
  p: ClassicProjectileState,
  action: ClassicAction,
  collision: Collision | null,
  timer: boolean,
  info: Actions,
): void {
  const { dt } = step;
  const { push, spawn } = reactToImpact({
    step,
    p,
    action,
    collision,
    timer,
    info,
  });
  if (push && collision?.worm) {
    const direction = norm(p.vx, p.vy);
    collision.worm.vx = add(collision.worm.vx, mul(mul(direction.x, 100), dt));
    collision.worm.vy = add(collision.worm.vy, mul(mul(direction.y, 100), dt));
  }
  if (spawn) info.spawn = true;
}

export function finishProjectileActions(
  step: ProjectileStep,
  p: ClassicProjectileState,
  d: ClassicProjectile,
  info: Actions,
  pool: Map<number, ClassicProjectileState>,
): void {
  const { world, worms, ports } = step;
  let explosionVisual: CombatEffect | undefined;
  if (info.explode) {
    let damage = info.damage;
    if (info.timer)
      damage =
        d.playerHit.name === "explode"
          ? d.playerHit.damage
          : d.timer?.name === "explode"
            ? d.timer.damage
            : 0;
    explosionVisual = explosion(world, p, damage, ports, worms);
    info.remove = true;
  }
  if (info.dirt) {
    let count = 0;
    for (const [dx, dy] of [
      [-6, -6],
      [6, -6],
      [0, 6],
    ])
      count += ports.placeDirt(add(p.x, dx!), add(p.y, dy!), false);
    ports.onDirtRemoved?.(p.owner, -count);
    info.remove = true;
  }
  if (info.green) {
    const placed = ports.placeDirt(p.x, p.y, true);
    ports.onDirtRemoved?.(p.owner, -placed);
    info.remove = true;
  }
  if (info.trail && d.trail) spawnChildren(world, p, d.trail, true, pool);
  if (info.spawn && d.spawn) spawnChildren(world, p, d.spawn, false, pool);
  // Native Proj_DoActionInfo plays the selected sample after the physical action and child spawns.
  // Every sound-bearing Classic action is a nonnegative explosion, so reuse its existing stable visual id.
  if (info.sound && explosionVisual) explosionVisual.sound = info.sound;
}

/** Classic's beam has width one, stops on the first solid pixel or first worm, and has no radial blast. */
export function fireBeam(
  world: CombatWorld,
  worm: CombatWorm,
  weapon: Extract<ClassicWeapon, { type: "beam" }>,
  angle: number,
  ports: CombatPorts,
  origin: Pick<CombatWorm, "x" | "y"> = worm,
): void {
  const direction = angleVector(angle);
  let x = origin.x,
    y = origin.y;
  const limit = Math.min(weapon.beam.length, ports.width + ports.height + 8);
  for (let i = 0; i < limit; i++) {
    const material = ports.material(Math.trunc(x), Math.trunc(y));
    if (weapon.beam.damage !== -1 && ports.beamBonusAt?.(x, y)) {
      explosionAt(world, x, y, 0, worm.id, world.elapsedMs, ports, world.worms);
      break;
    }
    if (x <= 0 || y <= 0 || !material.particlePass) {
      if (weapon.beam.damage !== -1) {
        const removed = ports.carveHole(weapon.beam.damage, x, y);
        ports.onDirtRemoved?.(worm.id, removed);
      }
      break;
    }
    let hit = false;
    for (const target of world.worms)
      if (
        target.alive &&
        target.id !== worm.id &&
        length2(sub(x, target.x), sub(y, target.y)) < 25
      ) {
        ports.injure(target.id, weapon.beam.playerDamage, worm.id);
        hit = true;
        break;
      }
    if (hit) break;
    x = add(x, direction.x);
    y = add(y, direction.y);
  }
  effect(world, "beam", origin.x, origin.y, 1, 300, {
    endX: x,
    endY: y,
    owner: worm.id,
  });
}
