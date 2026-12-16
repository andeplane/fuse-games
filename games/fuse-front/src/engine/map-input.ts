import { MapError, type Tile } from "./map-schema.js";

export const isInt = (
  value: unknown,
  low: number,
  high: number,
): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= low &&
  value <= high;

export const isList = (
  value: unknown,
  low: number,
  high: number,
): value is unknown[] =>
  Array.isArray(value) && value.length >= low && value.length <= high;

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export function fail(message: string): never {
  throw new MapError(message);
}
export interface Claims {
  tile: (value: unknown, label: string) => Tile;
  claim: (spot: Tile, label: string) => void;
  taken: Map<number, string>;
}

export function tileClaims({
  width,
  height,
}: {
  width: number;
  height: number;
}): Claims {
  const taken = new Map<number, string>();
  const tile = (value: unknown, label: string): Tile => {
    if (!isRecord(value)) return fail(`${label}: an object with x and y`);
    const { x, y } = value;
    if (!isInt(x, 0, width - 1) || !isInt(y, 0, height - 1))
      return fail(`${label}: (${String(x)}, ${String(y)}) is off the map`);
    return { x, y };
  };
  const claim = (spot: Tile, label: string): void => {
    const key = spot.y * width + spot.x;
    const other = taken.get(key);
    if (other !== undefined)
      fail(`${label}: (${spot.x}, ${spot.y}) is already ${other}`);
    taken.set(key, label);
  };
  return { tile, claim, taken };
}
