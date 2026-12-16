/**
 * Maps: the JSON a map file holds, and `loadMap`, which validates it and derives what the rules read — each tile's
 * terrain and sector, and every building site (the map's buildings, then its forts by seat) with its sector and
 * door. A map file never draws sector borders: each walkable tile belongs to the nearest flag by 8-direction walking
 * distance (no corner cutting), ties going to the lower flag index. The loaded map is frozen and holds no state, so a
 * peer rebuilds it identically and it stays out of the checkpoint.
 */
import { canEnterTile, DIRS } from "./flow.js";
import { BUILDING_KINDS, MAX_SEATS, type BuildingKind } from "./tuning.js";
import {
  TERRAIN,
  type Terrain,
  type Tile,
  type Lane,
  BIOMES,
  type Biome,
  type Site,
  type GameMap,
  MAP_MIN,
  MAP_MAX,
  MAX_FLAGS,
  MAX_SITES,
  walkable,
} from "./map-schema.js";
import { isInt, isRecord, fail, type Claims, tileClaims } from "./map-input.js";
import { readLanes } from "./map-lanes.js";
import { checkSymmetry } from "./map-symmetry.js";
export {
  TERRAIN,
  type Terrain,
  type Tile,
  type MapFile,
  LANE_NAMES,
  type LaneName,
  type Symmetry,
  type LaneSide,
  type Lane,
  type SectorKind,
  BIOMES,
  type Biome,
  type Site,
  type GameMap,
  MAP_MIN,
  MAP_MAX,
  MAX_FLAGS,
  MAX_SITES,
  MAX_WAYPOINTS,
  TOWERS_PER_SIDE,
  LANE_BASE_REACH,
  LANE_SLOT_REACH,
  LANE_CLEAR,
  traceLine,
  MapError,
  terrainAt,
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
function readRows(
  terrain: unknown,
  { width, height }: Pick<GameMap, "width" | "height">,
) {
  if (!Array.isArray(terrain) || terrain.length !== height)
    return fail(`terrain: ${height} rows`);
  for (const [y, row] of terrain.entries()) {
    if (typeof row !== "string" || row.length !== width)
      fail(`terrain row ${y}: ${width} characters`);
    for (const char of row as string)
      if (!(char in TERRAIN))
        fail(`terrain row ${y}: unknown terrain '${char}'`);
  }
  return terrain as string[];
}

function readGround(raw: Record<string, unknown>) {
  const { name, width, height, terrain } = raw;
  if (typeof name !== "string" || name.length < 1 || name.length > 40)
    fail("name: 1 to 40 characters");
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
      open[y * width + x] = row[x] === "." || row[x] === "=" ? 1 : 0;
  return {
    name: name as string,
    biome: biome as Biome,
    width,
    height,
    rows,
    open,
    at,
  };
}

type Ground = ReturnType<typeof readGround>;

function readFlags(flags: unknown, ground: Ground, claims: Claims) {
  const { width, at, open } = ground;
  const { tile, claim } = claims;
  if (!Array.isArray(flags) || flags.length < 1 || flags.length > MAX_FLAGS)
    return fail(`flags: 1 to ${MAX_FLAGS}`);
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

function sitePlacer(
  ground: Ground,
  claims: Claims,
  sectorOf: readonly number[],
) {
  const { width, height, at } = ground;
  const { tile, claim } = claims;
  const sites: Site[] = [];
  const place = (
    value: unknown,
    kind: BuildingKind,
    seat: number,
    label: string,
  ): void => {
    const spot = tile(value, label);
    if (at(spot) !== "open")
      fail(`${label}: (${spot.x}, ${spot.y}) is not open ground`);
    claim(spot, label);
    const door = { x: spot.x, y: spot.y + 1 };
    if (kind === "robotFactory" || kind === "vehicleFactory") {
      if (door.y >= height || !walkable(at(door)))
        fail(`${label}: its door (${door.x}, ${door.y}) is not walkable`);
    }
    sites.push({
      id: sites.length,
      kind,
      x: spot.x,
      y: spot.y,
      sector: sectorOf[spot.y * width + spot.x]!,
      seat,
      door,
      lane: -1,
      tier: -1,
      team: -1,
    });
  };
  return { sites, place };
}

function fortSeat(value: unknown) {
  return isRecord(value) && isInt(value.seat, 0, MAX_SEATS)
    ? value.seat
    : MAX_SEATS;
}

function placeForts(forts: unknown[], builder: ReturnType<typeof sitePlacer>) {
  const { sites, place } = builder;
  const seats = new Set<number>();
  const homes = new Map<number, number>();
  const ordered = [...forts].sort((a, b) => fortSeat(a) - fortSeat(b));
  for (const value of ordered) {
    const seat = isRecord(value) ? value.seat : undefined;
    if (!isInt(seat, 0, MAX_SEATS - 1))
      return fail(`fort: seat ${String(seat)} is not 0 to ${MAX_SEATS - 1}`);
    if (seats.has(seat)) fail(`fort: seat ${seat} has two forts`);
    seats.add(seat);
    place(value, "fort", seat, `fort ${seat}`);
    const home = sites[sites.length - 1]!.sector;
    const other = homes.get(home);
    if (other !== undefined)
      fail(`fort ${seat}: shares home sector ${home} with fort ${other}`);
    homes.set(home, seat);
  }
  if (!seats.has(0) || !seats.has(1))
    fail("forts: seats 0 and 1 need one each, so a duel can be played");
  return homes;
}

function placeBuildings(
  buildings: unknown[],
  { place }: ReturnType<typeof sitePlacer>,
) {
  for (const [index, value] of buildings.entries()) {
    const kind = isRecord(value) ? value.kind : undefined;
    if (
      typeof kind !== "string" ||
      kind === "fort" ||
      !(BUILDING_KINDS as readonly string[]).includes(kind)
    )
      fail(`building ${index}: unknown kind ${String(kind)}`);
    place(value, kind as BuildingKind, -1, `building ${index}`);
  }
}

function checkDoors(sites: Site[], width: number, taken: Claims["taken"]) {
  // Doors last, once every site is placed: no door may open into another building.
  for (const site of sites)
    if (site.kind === "robotFactory" || site.kind === "vehicleFactory") {
      const other = taken.get(site.door.y * width + site.door.x);
      if (other !== undefined && !other.startsWith("flag"))
        fail(`${site.kind} at (${site.x}, ${site.y}): its door is ${other}`);
    }
}

function readSites(
  raw: Record<string, unknown>,
  ground: Ground,
  claims: Claims,
  sectorOf: readonly number[],
) {
  const { buildings, forts } = raw;
  const { width } = ground,
    { taken } = claims;
  if (!Array.isArray(buildings) || !Array.isArray(forts))
    return fail("buildings and forts: arrays");
  if (buildings.length + forts.length > MAX_SITES)
    fail(`buildings and forts: at most ${MAX_SITES}`);
  const builder = sitePlacer(ground, claims, sectorOf);
  const { sites } = builder;
  placeBuildings(buildings, builder);
  const homes = placeForts(forts, builder);
  checkDoors(sites, width, taken);
  return { sites, homes };
}

function addTowers(map: GameMap, sites: Site[]) {
  const { width, sectorOf } = map;
  // The lanes' structures, lane by lane and team by team, front line first: turrets of their team (`world.ts`).
  for (const [lane, each] of map.lanes.entries())
    for (const [team, side] of each.sides.entries())
      for (const [tier, spot] of [...side.towers, side.gate].entries())
        sites.push({
          id: sites.length,
          kind: "turret",
          x: spot.x,
          y: spot.y,
          sector: sectorOf[spot.y * width + spot.x]!,
          seat: -1,
          door: { x: spot.x, y: spot.y + 1 },
          lane,
          tier,
          team,
        });
}

const deepFreeze = <T>(value: T): T => {
  if (typeof value === "object" && value !== null) {
    for (const each of Object.values(value)) deepFreeze(each);
    Object.freeze(value);
  }
  return value;
};

/** Validates a parsed map file and derives its sectors and sites, or throws a `MapError` naming the first fault. */
export function loadMap(raw: unknown): GameMap {
  if (!isRecord(raw)) return fail("a map is a JSON object");
  const ground = readGround(raw);
  const { width, height, rows, open, name, biome } = ground;
  const claims = tileClaims(ground);
  const { flagTiles, sectorOf } = readFlags(raw.flags, ground, claims);
  const { sites, homes } = readSites(raw, ground, claims, sectorOf);
  const map: GameMap & { lanes: Lane[]; camps: Tile[] } = {
    name,
    biome,
    width,
    height,
    terrain: [...rows],
    sectorOf,
    flags: flagTiles,
    sites,
    sectorKinds: flagTiles.map((_, sector) =>
      homes.has(sector) ? "home" : raw.lanes === undefined ? "open" : "jungle",
    ),
    lanes: [],
    camps: [],
  };
  if (raw.lanes !== undefined) readLanes(map, raw, open, claims);
  else if (raw.camps !== undefined) fail("camps: only on a map with lanes");
  if (raw.symmetry !== undefined) checkSymmetry(map, raw.symmetry);
  addTowers(map, sites);
  return deepFreeze(map);
}

/** The sector of a tile, or -1 off the map or on a tile nothing walks on. */
export function sectorAt(map: GameMap, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return -1;
  return map.sectorOf[ty * map.width + tx]!;
}

/** The flag index on a tile, or -1. */
export function flagAt(map: GameMap, tx: number, ty: number): number {
  // A flag's own tile always lies in its sector, so the sector names the only flag that can stand there.
  const sector = sectorAt(map, tx, ty);
  const flag = map.flags[sector];
  return flag !== undefined && flag.x === tx && flag.y === ty ? sector : -1;
}
