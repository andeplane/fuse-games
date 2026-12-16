/** Shared bounded readers for native AI snapshots and search graphs. */
import { MAX_AI_PATH_NODES } from "./ai-path.js";
import type { AiPoint } from "./ai-geometry.js";
export const integer = (
  raw: unknown,
  low: number,
  high: number,
): raw is number =>
  typeof raw === "number" &&
  Number.isSafeInteger(raw) &&
  raw >= low &&
  raw <= high;
export const native = (raw: unknown): raw is number =>
  typeof raw === "number" && Number.isFinite(raw) && Math.fround(raw) === raw;
export const record = (raw: unknown): raw is Record<string, unknown> =>
  raw !== null &&
  typeof raw === "object" &&
  !Array.isArray(raw) &&
  (Object.getPrototypeOf(raw) === Object.prototype ||
    Object.getPrototypeOf(raw) === null);
export const keys = (
  raw: Record<string, unknown>,
  expected: readonly string[],
): boolean =>
  Object.keys(raw).length === expected.length &&
  expected.every((key) => Object.hasOwn(raw, key));
export function point(raw: unknown): AiPoint | undefined {
  if (
    !Array.isArray(raw) ||
    raw.length !== 2 ||
    !native(raw[0]) ||
    !native(raw[1]) ||
    Math.abs(raw[0]) > 16384 ||
    Math.abs(raw[1]) > 16384
  )
    return;
  return { x: raw[0], y: raw[1] };
}
export function points(raw: unknown): AiPoint[] | undefined {
  if (!Array.isArray(raw) || raw.length > MAX_AI_PATH_NODES) return;
  const result: AiPoint[] = [];
  for (const value of raw) {
    const p = point(value);
    if (!p) return;
    result.push(p);
  }
  return result;
}
export const tuple = (p: AiPoint): [number, number] => [p.x, p.y];
