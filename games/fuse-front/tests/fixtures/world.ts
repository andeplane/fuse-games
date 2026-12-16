import type { World, Hero, UnitKind } from "../../src/engine/index.js";
import { addUnit } from "./heroes.js";

/** A world with a replacement for one hero, leaving the input world alone. */
export const withHero = (
  world: World,
  seat: number,
  patch: Partial<Hero>,
): World => ({
  ...world,
  heroes: world.heroes.map((h) => (h.seat === seat ? { ...h, ...patch } : h)),
});

/** A world with one extra unit. Keep the original world and its unit list intact. */
export function withUnit(
  world: World,
  owner: number,
  kind: UnitKind,
  tx: number,
  ty: number,
  hp = 1000,
): World {
  const copy = { ...world, units: [...world.units] };
  addUnit(copy, owner, kind, tx, ty, hp);
  return copy;
}

/** Freeze nested input data before checking a simulation step for mutation. */
export const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null) {
    for (const each of Object.values(value)) deepFreeze(each);
    Object.freeze(value);
  }
  return value;
};
