import type { WorldView } from "../engine/classic/codec.js";
import { decodeTerrainRow } from "../engine/classic/terrain.js";
import { AIR, ROCK } from "../engine/classic/terrain-types.js";
const ROCK_COLOR = [56, 80, 105] as const;
const EDGE_COLOR = [143, 87, 190] as const;
const GRAIN_COLOR = [52, 34, 72] as const;
const DIRT_COLOR = [35, 24, 49] as const;

function paintRow(
  ground: CanvasRenderingContext2D,
  decoded: Uint8Array[],
  { width, y }: { width: number; y: number },
) {
  const pixels = ground.createImageData(width, 1),
    row = decoded[y]!;
  for (let x = 0; x < width; x++) {
    const material = row[x];
    if (material === AIR) continue;
    const edge =
      row[x - 1] === AIR ||
      row[x + 1] === AIR ||
      decoded[y - 1]?.[x] === AIR ||
      decoded[y + 1]?.[x] === AIR;
    const color =
      material === ROCK
        ? ROCK_COLOR
        : edge
          ? EDGE_COLOR
          : (x * 7 + y * 11) % 29 < 3
            ? GRAIN_COLOR
            : DIRT_COLOR;
    const at = x * 4;
    pixels.data[at] = color[0]!;
    pixels.data[at + 1] = color[1]!;
    pixels.data[at + 2] = color[2]!;
    pixels.data[at + 3] = 255;
  }
  ground.putImageData(pixels, 0, y);
}
function changedRows(
  { width, height, rows }: WorldView["terrain"],
  oldRows: string[],
  decoded: Uint8Array[],
) {
  const changed = new Set<number>();
  for (let y = 0; y < height; y++)
    if (oldRows[y] !== rows[y]) {
      decoded[y] = decodeTerrainRow(rows[y]!, width);
      changed.add(y);
      if (y > 0) changed.add(y - 1);
      if (y + 1 < height) changed.add(y + 1);
    }

  return changed;
}
export function createGround() {
  const terrain = document.createElement("canvas"),
    ground = terrain.getContext("2d")!;
  let oldRows: string[] = [],
    decoded: Uint8Array[] = [];

  return (world: WorldView) => {
    const { width, height, rows } = world.terrain;
    if (terrain.width !== width || terrain.height !== height) {
      terrain.width = width;
      terrain.height = height;
      oldRows = [];
      decoded = [];
    }
    const changed = changedRows(world.terrain, oldRows, decoded);
    for (const y of changed) paintRow(ground, decoded, { width, y });
    oldRows = rows.slice();
    return terrain;
  };
}
