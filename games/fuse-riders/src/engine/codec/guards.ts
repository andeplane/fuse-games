import { MAX_ARENA_WIDTH } from "../game.js";
import { loggedRiderName } from "../rider-name.js";

export type Guard = (value: unknown) => boolean;
export const record = (v: unknown): v is Record<string, unknown> =>
  v !== null &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  !(v instanceof Map);
export const number: Guard = (v) =>
  typeof v === "number" &&
  Number.isFinite(v) &&
  Math.abs(v) <= Number.MAX_SAFE_INTEGER;
export const integer: Guard = (v) =>
  number(v) && Number.isSafeInteger(v) && (v as number) >= 0;
export const range =
  (min: number, max: number): Guard =>
  (v) =>
    number(v) && (v as number) >= min && (v as number) <= max;
export const count =
  (max: number): Guard =>
  (v) =>
    integer(v) && (v as number) <= max;
export const text: Guard = (v) =>
  typeof v === "string" && v.length > 0 && v.length <= 128;
/** The log's own bound: a name reaches a state only through a JOIN or BOT entry, so a checkpoint admits what those do. */
export const name: Guard = loggedRiderName;
export const boolean: Guard = (v) => typeof v === "boolean";
export const optional =
  (guard: Guard): Guard =>
  (v) =>
    v === undefined || guard(v);
export const array =
  (guard: Guard, max: number): Guard =>
  (v) =>
    Array.isArray(v) && v.length <= max && v.every(guard);
export const shape =
  (fields: Record<string, Guard>): Guard =>
  (v) =>
    record(v) &&
    Object.keys(v).every((key) => Object.hasOwn(fields, key)) &&
    Object.entries(fields).every(([key, guard]) => guard(v[key]));
export const map =
  (keyGuard: Guard, valueGuard: Guard, max: number): Guard =>
  (v) =>
    v instanceof Map &&
    v.size <= max &&
    [...v].every(([key, value]) => keyGuard(key) && valueGuard(value));
const OFF_BOARD_MARGIN = 1000;
export const position = range(
  -OFF_BOARD_MARGIN,
  MAX_ARENA_WIDTH + OFF_BOARD_MARGIN,
);
