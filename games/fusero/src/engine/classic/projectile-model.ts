/* LX56 projectile simulation — altered TypeScript port for Fusero.
 * Original merged ProjAction/CProjectile code by Albert Zeyer, 2009-05-22;
 * based on Jason Boettcher's work, enhanced by Dark Charlie and Albert Zeyer.
 * Code under LGPL. Upstream 0a20c6d0a10ed63b28a15f05c771913c294efbf6:
 * PhysicsLX56_Projectiles.cpp, CProjectile.cpp, CClient_Game.cpp and MathLib.cpp.
 */
import { CLASSIC_PROJECTILES } from "./catalog.js";
import type { ClassicProjectile } from "./catalog-types.js";
import type {
  ClassicProjectileState,
  CombatEffect,
  CombatWorld,
  CombatWorm,
  CombatPorts,
} from "./combat-types.js";
import { f, length2, mul } from "./physics-types.js";
import { fixedRandom } from "./random.js";
import { cos, sin } from "./math.js";
export const TOP = 1,
  RIGHT = 2,
  BOTTOM = 4,
  LEFT = 8;
export interface Collision {
  worm: CombatWorm | null;
  terrain: boolean;
  border: boolean;
  onlyDirt: boolean;
}
export type ProjectileOrigin = Pick<
  ClassicProjectileState,
  "x" | "y" | "vx" | "vy"
>;
export const noCollision = (): Collision => ({
  worm: null,
  terrain: false,
  border: false,
  onlyDirt: false,
});
export const hasCollision = (c: Collision) => !!c.worm || c.terrain;
export interface ProjectileStep {
  world: CombatWorld;
  worms: readonly CombatWorm[];
  ports: CombatPorts;
  dt: number;
}

export const norm = (
  x: number,
  y: number,
): { x: number; y: number; length: number } => {
  const length = f(Math.sqrt(length2(x, y)));
  return length > 0
    ? { x: f(x / length), y: f(y / length), length }
    : { x: 0, y: 0, length: 0 };
};
export function angleVector(angle: number): { x: number; y: number } {
  const radians = mul(angle, f(Math.PI / 180));
  return { x: f(cos(radians)), y: f(sin(radians)) };
}
export const nextFixed = (p: ClassicProjectileState): number => {
  const value = fixedRandom(p.randomIndex);
  p.randomIndex = (p.randomIndex + 1) % 255;
  return value;
};
export const description = (p: ClassicProjectileState): ClassicProjectile =>
  CLASSIC_PROJECTILES[p.descriptorId]!;

export function effect(
  world: CombatWorld,
  kind: CombatEffect["kind"],
  x: number,
  y: number,
  radius: number,
  lifeMs: number,
  extra: Partial<Pick<CombatEffect, "endX" | "endY" | "owner" | "sound">> = {},
): CombatEffect {
  const visual: CombatEffect = {
    id: world.nextId++,
    kind,
    x: f(x),
    y: f(y),
    radius,
    lifeMs,
    ...extra,
  };
  world.effects.push(visual);
  // Presentation pool only: every physical action/projectile still executes at the native 3000-slot limit.
  if (world.effects.length > 12000)
    world.effects.splice(0, world.effects.length - 12000);
  return visual;
}
export function calculateCheckSteps(p: ClassicProjectileState): void {
  p.minCheck = 4;
  p.maxCheck = 6;
  p.avgCheck = 4;
  p.checkSpeedLen = Math.trunc(length2(p.vx, p.vy));
  if (p.checkSpeedLen < 14000) {
    p.minCheck = 0;
    p.maxCheck = 3;
    p.avgCheck = 2;
  } else if (p.checkSpeedLen < 75000) {
    p.minCheck = 0;
    p.maxCheck = 4;
    p.avgCheck = 2;
  } else if (p.checkSpeedLen < 250000) {
    p.minCheck = 1;
    p.maxCheck = 5;
    p.avgCheck = 2;
  } else {
    const rnd = (p.randomIndex % 3) * Math.sign(nextFixed(p));
    p.minCheck = 6;
    if (description(p).hit.name === "bounce") {
      p.maxCheck = 2;
      p.avgCheck = 2;
    } else {
      p.maxCheck = 9 + rnd;
      p.avgCheck = 6 + rnd;
    }
  }
}
