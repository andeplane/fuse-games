import { uint32 } from "fuse-netcode";

export const MAX_COUNTER = 1_000_000;
export const count = (value: unknown, most = MAX_COUNTER): value is number =>
  uint32(value) && value <= most;
export const isTuple = (
  value: unknown,
  length: number,
): value is readonly unknown[] =>
  Array.isArray(value) && value.length === length;
export const word = (v: unknown): v is number => count(v, 65535);
