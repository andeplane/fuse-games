/** Validate the terrain and compute the owning flag of each walkable tile. */
import { canEnterTile, DIRS } from "./flow.js";
import { isInt, isList, fail, type Claims } from "./map-input.js";
import {
  TERRAIN,
  type Terrain,
  type Tile,
  BIOMES,
  type Biome,
  type GameMap,
  MAP_MIN,
  MAP_MAX,
  MAX_FLAGS,
  walkable,
} from "./map-schema.js";

/**
 * Each tile's nearest flag by walking distance. Seed the FIFO in flag order. Each distance layer then visits
 * owners in that order, so the first visit to a tile takes the lowest flag index among equally near flags.
 */
function assignSectors(
  { width, height, open }: Ground,
  flags: readonly Tile[],
): number[] {
  const tiles = width * height;
  const owner = new Int32Array(tiles).fill(-1);
  const queue = new Int32Array(tiles);
  const isOpen = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < width && y < height && open[y * width + x] === 1;
  let count = 0;
  for (const [index, flag] of flags.entries()) {
    const at = flag.y * width + flag.x;
    owner[at] = index;
    queue[count++] = at;
  }
  for (let i = 0; i < count; i++) {
    const at = queue[i]!;
    const x = at % width,
      y = (at - x) / width;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx,
        ny = y + dy;
      const to = ny * width + nx;
      if (owner[to]! >= 0 || !canEnterTile(isOpen, nx, ny, dx, dy)) continue;
      owner[to] = owner[at]!;
      queue[count++] = to;
    }
  }
  return Array.from(owner);
}
function checkRow([y, row]: [number, unknown], width: number) {
  if (typeof row !== "string" || row.length !== width)
    return fail(`terrain row ${y}: ${width} characters`);
  for (const char of row)
    if (!(char in TERRAIN)) fail(`terrain row ${y}: unknown terrain '${char}'`);
}

function readRows(
  terrain: unknown,
  { width, height }: Pick<GameMap, "width" | "height">,
) {
  if (!Array.isArray(terrain) || terrain.length !== height)
    return fail(`terrain: ${height} rows`);
  for (const entry of terrain.entries()) checkRow(entry, width);
  return terrain as string[];
}

export function readGround(raw: Record<string, unknown>) {
  const { name, width, height, terrain } = raw;
  if (typeof name !== "string" || name.length < 1 || name.length > 40)
    return fail("name: 1 to 40 characters");
  const biome = raw.biome ?? "desert";
  if (!(BIOMES as readonly unknown[]).includes(biome))
    fail(`biome: one of ${BIOMES.join(", ")}`);
  if (!isInt(width, MAP_MIN, MAP_MAX) || !isInt(height, MAP_MIN, MAP_MAX))
    return fail(`width and height: whole numbers ${MAP_MIN} to ${MAP_MAX}`);
  const rows = readRows(terrain, { width, height });
  const at = ({ x, y }: Tile): Terrain =>
    TERRAIN[rows[y]![x] as keyof typeof TERRAIN];
  const open = new Uint8Array(width * height);
  for (const [y, row] of rows.entries())
    for (let x = 0; x < width; x++)
      open[y * width + x] = Number(
        walkable(TERRAIN[row[x] as keyof typeof TERRAIN]),
      );
  return {
    name,
    biome: biome as Biome,
    width,
    height,
    rows,
    open,
    at,
  };
}

export type Ground = ReturnType<typeof readGround>;

export function readFlags(flags: unknown, ground: Ground, claims: Claims) {
  const { width, at, open } = ground;
  const { tile, claim } = claims;
  if (!isList(flags, 1, MAX_FLAGS)) return fail(`flags: 1 to ${MAX_FLAGS}`);
  const flagTiles = flags.map((value: unknown, index) => {
    const spot = tile(value, `flag ${index}`);
    if (!walkable(at(spot)))
      fail(`flag ${index}: (${spot.x}, ${spot.y}) is not walkable`);
    claim(spot, `flag ${index}`);
    return spot;
  });
  const sectorOf = assignSectors(ground, flagTiles);
  for (const [index, sector] of sectorOf.entries())
    if (open[index] && sector < 0)
      fail(
        `terrain: (${index % width}, ${(index - (index % width)) / width}) is walkable but no flag reaches it`,
      );
  return { flagTiles, sectorOf };
}
