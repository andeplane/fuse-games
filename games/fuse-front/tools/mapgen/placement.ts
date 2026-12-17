import { next, type Tile } from "../../src/engine/index.js";
import type { Template } from "./generate.js";
/** A seeded integer stream (the engine's mulberry32). */
export class Rand {
  constructor(private state: number) {}
  /** A whole number in [0, count). */
  int(count: number): number {
    const draw = next(this.state);
    this.state = draw.state;
    return draw.value % count;
  }
  range(low: number, high: number): number {
    return low + this.int(high - low + 1);
  }
}
/** The tile a west-half tile maps to on the east half. */
export function imageOf(
  template: Pick<Template, "width" | "height" | "symmetry">,
  x: number,
  y: number,
): Tile {
  const { width, height, symmetry } = template;
  return symmetry === "mirror"
    ? { x: width - 1 - x, y }
    : { x: width - 1 - x, y: height - 1 - y };
}
/** The first free tile within `radius` of (x, y), nearest rings first, starting at a drawn offset. */
export function nearbyTile(
  { x, y }: Tile,
  radius: number,
  rand: Rand,
  free: (tile: Tile) => boolean,
): Tile | undefined {
  for (let r = 1; r <= radius; r++) {
    const ring: Tile[] = [];
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++)
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r)
          ring.push({ x: x + dx, y: y + dy });
    const from = rand.int(ring.length);
    for (let i = 0; i < ring.length; i++) {
      const at = ring[(from + i) % ring.length]!;
      if (free(at)) return at;
    }
  }
  return undefined;
}

export function clearAround(
  get: (x: number, y: number) => string,
  { x, y }: Tile,
) {
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++)
      if (get(x + dx, y + dy) !== ".") return false;
  return true;
}

type Footprint = "tile" | "factory";
interface PlacementGrid {
  width: number;
  /** Restrict the original site to the western half on classic maps only. */
  westEnd?: number;
  get(x: number, y: number): string;
  image(tile: Tile): Tile;
}

/** Reserve both halves of a map together. Both factory doors face south, even on a rotated map. */
export function pairedSites(
  { width, westEnd, get, image }: PlacementGrid,
  rand: Rand,
) {
  const claimed = new Set<number>();
  const open = ({ x, y }: Tile, rowOffset = 0) =>
    get(x, y + rowOffset) === "." && !claimed.has((y + rowOffset) * width + x);
  const free = (tile: Tile, kind: Footprint = "tile") => {
    if (westEnd !== undefined && (tile.x < 1 || tile.x >= westEnd))
      return false;
    const twin = image(tile);
    return (
      open(tile) &&
      open(twin) &&
      (kind !== "factory" || (open(tile, 1) && open(twin, 1)))
    );
  };
  const reserve = ({ x, y }: Tile, kind: Footprint) => {
    claimed.add(y * width + x);
    if (kind === "factory") claimed.add((y + 1) * width + x);
  };
  const claim = (tile: Tile, kind: Footprint = "tile") => {
    reserve(tile, kind);
    reserve(image(tile), kind);
  };
  const near = (p: Tile, radius: number, kind: Footprint = "tile") =>
    nearbyTile(p, radius, rand, (q) => free(q, kind));
  return { free, claim, near };
}
