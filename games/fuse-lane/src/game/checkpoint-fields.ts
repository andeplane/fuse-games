import { validGoal } from "./rules.js";
import { type Goals } from "./state.js";

export const MONEY = 1e12;
const TEXT = 240;

export const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
export const int = (value: unknown, lo: number, hi: number): value is number =>
  Number.isSafeInteger(value) &&
  (value as number) >= lo &&
  (value as number) <= hi;
export const num = (value: unknown, lo: number, hi: number): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= lo &&
  value <= hi;
export const bool = (value: unknown): value is boolean =>
  typeof value === "boolean";
export const text = (value: unknown): value is string =>
  typeof value === "string" && value.length <= TEXT;
/** Exactly these keys, own and enumerable. */
export const keys = (
  value: Record<string, unknown>,
  names: readonly string[],
): boolean =>
  Object.keys(value).length === names.length &&
  names.every((name) => Object.hasOwn(value, name));
export function list<T>(
  raw: unknown,
  most: number,
  each: (value: unknown) => value is T,
  exact = false,
): T[] | undefined {
  if (
    !Array.isArray(raw) ||
    raw.length > most ||
    (exact && raw.length !== most)
  )
    return;
  return raw.every(each) ? [...(raw as T[])] : undefined;
}

export type Fields = Record<string, unknown>;
export const goals = (raw: unknown): Goals | undefined => {
  const values = list(raw, 4, validGoal, true);
  return values ? (values as Goals) : undefined;
};
