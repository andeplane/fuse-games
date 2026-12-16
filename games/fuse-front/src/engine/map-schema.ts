import type { BuildingKind } from "./tuning.js";
export const TERRAIN = {
  ".": "open",
  "#": "rock",
  "~": "water",
  "=": "bridge",
  "^": "cliff",
} as const;
export type Terrain = (typeof TERRAIN)[keyof typeof TERRAIN];

export interface Tile {
  x: number;
  y: number;
}

/** The file format. Coordinates are tiles, (0, 0) at the top left; `terrain` is one string per row. */
export interface MapFile {
  name: string;
  width: number;
  height: number;
  terrain: string[];
  flags: Tile[];
  buildings: { kind: Exclude<BuildingKind, "fort">; x: number; y: number }[];
  forts: { seat: number; x: number; y: number }[];
  /** How the ground looks; the rules never read it. Desert when absent. */
  biome?: Biome;
  /** A lane map's lanes (see `Lane`). Optional until the wave rules (v3 M2) require them. */
  lanes?: Lane[];
  /** A lane map's neutral camp slots: exactly one in every jungle sector. */
  camps?: Tile[];
  /** The symmetry the map promises between seat 2k's ground and seat 2k + 1's, which `loadMap` then checks. */
  symmetry?: Symmetry;
}

export const LANE_NAMES = ["top", "mid", "bot"] as const;
export type LaneName = (typeof LANE_NAMES)[number];
export type Symmetry = "mirror" | "rotate";

/** One team's structure slots on a lane: `towers` front line first (outer, inner), then the `gate` turret by its base. */
export interface LaneSide {
  towers: Tile[];
  gate: Tile;
}

/**
 * A lane: `path` runs from team 0's base to team 1's, straight lines between waypoints that walk without cutting a
 * corner (`traceLine`); `sides` holds team 0's slots, then team 1's. Lane ground carries no flag: the sectors off it
 * are the jungle.
 */
export interface Lane {
  name: LaneName;
  path: Tile[];
  sides: LaneSide[];
}

/** How a sector plays: a fort's home, jungle (a lane map's sectors off the lanes) or open ground (older maps). */
export type SectorKind = "home" | "jungle" | "open";

export const BIOMES = ["desert", "arctic", "jungle", "volcanic"] as const;
export type Biome = (typeof BIOMES)[number];

export interface Site {
  /** Its index in `GameMap.sites`, and the id of the building standing on it. */
  id: number;
  kind: BuildingKind;
  x: number;
  y: number;
  sector: number;
  /** The fort's seat; -1 for every other building. */
  seat: number;
  /** The tile a factory's units step out onto, below the building. */
  door: Tile;
  /**
   * A lane structure's lane index, its tier on its side (0 the outer tower, 1 the inner, 2 the gate) and its team;
   * -1 for every other site. Each stands as a turret on its lane slot (`LaneSide`), after the map's own sites.
   */
  lane: number;
  tier: number;
  team: number;
}

export interface GameMap {
  readonly name: string;
  readonly biome: Biome;
  readonly width: number;
  readonly height: number;
  readonly terrain: readonly string[];
  /** Per tile (`y * width + x`): the sector's flag index, or -1 for a tile nothing walks on. */
  readonly sectorOf: readonly number[];
  readonly flags: readonly Readonly<Tile>[];
  readonly sites: readonly Readonly<Site>[];
  /** By sector. */
  readonly sectorKinds: readonly SectorKind[];
  /** Empty on a map without lanes. */
  readonly lanes: readonly Readonly<Lane>[];
  readonly camps: readonly Readonly<Tile>[];
}

export const MAP_MIN = 8;
export const MAP_MAX = 256;
export const MAX_FLAGS = 64;
export const MAX_SITES = 128;
export const MAX_WAYPOINTS = 32;
export const TOWERS_PER_SIDE = 2;
/** A lane's first and last waypoints lie this near (in tiles, either axis) a fort of the team whose base it leaves. */
export const LANE_BASE_REACH = 16;
/** A tower or gate slot lies this near its lane's path. */
export const LANE_SLOT_REACH = 4;
/** No jungle flag lies this near a lane's path: that ground is the lane's. */
export const LANE_CLEAR = 3;

export const abs = (value: number) => (value < 0 ? -value : value);
const sign = (value: number) => (value > 0 ? 1 : value < 0 ? -1 : 0);

/**
 * The tiles of the straight line from `a` to `b` (Bresenham, 8 directions), handed to `visit` with the step taken to
 * reach each one ([0, 0] for `a`); stops early, returning false, as soon as `visit` does.
 */
export function traceLine(
  a: Tile,
  b: Tile,
  visit: (x: number, y: number, dx: number, dy: number) => boolean,
): boolean {
  const dx = abs(b.x - a.x),
    dy = -abs(b.y - a.y);
  const sx = sign(b.x - a.x),
    sy = sign(b.y - a.y);
  let [x, y, err] = [a.x, a.y, dx + dy];
  if (!visit(x, y, 0, 0)) return false;
  while (x !== b.x || y !== b.y) {
    const twice = 2 * err;
    let [mx, my] = [0, 0];
    if (twice >= dy) [err, x, mx] = [err + dy, x + sx, sx];
    if (twice <= dx) [err, y, my] = [err + dx, y + sy, sy];
    if (!visit(x, y, mx, my)) return false;
  }
  return true;
}

export class MapError extends Error {}

export const terrainAt = (map: GameMap, x: number, y: number): Terrain =>
  TERRAIN[map.terrain[y]![x] as keyof typeof TERRAIN];

export const walkable = (terrain: Terrain): boolean =>
  terrain === "open" || terrain === "bridge";
