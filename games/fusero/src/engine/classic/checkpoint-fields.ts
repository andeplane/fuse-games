import { PHYSICS_MS } from "./classic-clock.js";
/** Strict readers for the Classic checkpoint scalar and motion fields. */
import { CLASSIC_PROJECTILES, CLASSIC_WEAPONS } from "./catalog.js";
const UINT32 = 0xffff_ffff;
export function record(raw: unknown): raw is Record<string, unknown> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    return false;
  const prototype: unknown = Object.getPrototypeOf(raw);
  return prototype === Object.prototype || prototype === null;
}
export function keys(
  raw: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const present = Object.keys(raw);
  return (
    present.length >= required.length &&
    present.length <= required.length + optional.length &&
    required.every((key) => Object.hasOwn(raw, key)) &&
    present.every((key) => required.includes(key) || optional.includes(key))
  );
}
export const integer = (raw: unknown, min = 0, max = UINT32): raw is number =>
  typeof raw === "number" &&
  Number.isSafeInteger(raw) &&
  raw >= min &&
  raw <= max;
/** Native state stores float32 values. Do not constrain legitimate recoil or long-lived mines to prototype limits. */
export const native = (raw: unknown): raw is number =>
  typeof raw === "number" && Number.isFinite(raw) && Math.fround(raw) === raw;
export const positiveNative = (raw: unknown): raw is number =>
  native(raw) && raw >= 0;
export const clock = (raw: unknown): raw is number =>
  integer(raw, 0, UINT32 * PHYSICS_MS + 60_000);
export const memberId = (raw: unknown): raw is string =>
  typeof raw === "string" &&
  /^[\w:.-]{1,64}$/.test(raw) &&
  !(raw in Object.prototype);
export const weaponId = (raw: unknown): raw is number =>
  integer(raw, 0, CLASSIC_WEAPONS.length - 1);
export const descriptorId = (raw: unknown): raw is number =>
  integer(raw, 0, CLASSIC_PROJECTILES.length - 1);

export function motion(raw: Record<string, unknown>) {
  const { x, y, vx, vy } = raw;
  if (!native(x) || !native(y) || !native(vx) || !native(vy)) return;
  return { x, y, vx, vy } as const;
}

export type WorldBounds = { width: number; height: number };
