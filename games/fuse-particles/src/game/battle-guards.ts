import {
  UPGRADES,
  PATHS,
  type BattleAction,
  type Levels,
  type Core,
  upgradeMax,
  pathSpecs,
} from "./battle-model.js";

type Guard<T> = (value: unknown) => value is T;
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function integer(min: number, max: number): Guard<number> {
  return (v): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
}
export function number(min: number, max: number): Guard<number> {
  return (v): v is number =>
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
}
export function list<T>(guard: Guard<T>, min: number, max: number): Guard<T[]> {
  return (v): v is T[] => {
    if (!Array.isArray(v) || v.length < min || v.length > max) return false;
    for (let i = 0; i < v.length; i++) if (!guard(v[i])) return false;
    return true;
  };
}
export function fields<T extends object>(guards: {
  [K in keyof T]: Guard<T[K]>;
}): Guard<T> {
  const entries = Object.entries<Guard<unknown>>(guards);
  return (v): v is T =>
    object(v) &&
    Object.keys(v).length === entries.length &&
    entries.every(([k, g]) => Object.hasOwn(v, k) && g(v[k]));
}
export function enumeration<const T extends string>(
  values: readonly T[],
): Guard<T> {
  return (v): v is T => typeof v === "string" && values.some((x) => v === x);
}
export const bool: Guard<boolean> = (v): v is boolean => typeof v === "boolean";
export const kind = enumeration(["laser", "weakness"]);
const upgrade = enumeration(UPGRADES),
  path = enumeration(PATHS);
export const siteId = integer(0, 5);
export function isBattleAction(v: unknown): v is BattleAction {
  if (!object(v) || !Object.hasOwn(v, "type")) return false;
  const n = Object.keys(v).length;
  switch (v.type) {
    case "nuke":
      return n === 1;
    case "upgrade":
      return n === 2 && upgrade(v.upgrade);
    case "research":
      return n === 2 && kind(v.tower);
    case "build":
      return n === 3 && kind(v.tower) && siteId(v.site);
    case "tower":
      return n === 2 && siteId(v.site);
    case "path":
      return n === 2 && path(v.path);
    default:
      return false;
  }
}
export const validLevels: Guard<Levels> = (v): v is Levels =>
  object(v) &&
  Object.keys(v).length === UPGRADES.length &&
  UPGRADES.every((k) => integer(0, upgradeMax[k])(v[k]));
export const validPaths: Guard<Core["paths"]> = (v): v is Core["paths"] =>
  object(v) &&
  Object.keys(v).length === PATHS.length &&
  PATHS.every((k) => integer(0, pathSpecs[k][2])(v[k]));
