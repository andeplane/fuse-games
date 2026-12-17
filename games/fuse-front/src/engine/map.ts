/**
 * Maps: the JSON a map file holds, and `loadMap`, which validates it and derives what the rules read — each tile's
 * terrain and sector, and every building site (the map's buildings, then its forts by seat) with its sector and
 * door. A map file never draws sector borders: each walkable tile belongs to the nearest flag by 8-direction walking
 * distance (no corner cutting), ties going to the lower flag index. The loaded map is frozen and holds no state, so a
 * peer rebuilds it identically and it stays out of the checkpoint.
 */
import type { GameMap } from "./map-schema.js";
import type { LaneMap } from "./map-lane-path.js";
import { fail, isRecord, tileClaims } from "./map-input.js";
import { readGround, readFlags } from "./map-ground.js";
import { readSites, addTowers } from "./map-sites.js";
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
  const map: LaneMap = {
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
