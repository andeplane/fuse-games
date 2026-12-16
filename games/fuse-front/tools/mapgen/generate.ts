/**
 * The map generator: a pure function from a template (size, seats, biome, features, flag count) and a seed to a map
 * file that `loadMap` accepts. It draws the west half (x < width / 2) and copies it onto the east half as a mirror
 * image or a half turn, so every seat 2k has the same ground as seat 2k + 1: forts, flags, factories, turrets, rocks,
 * cliffs, lakes and the river's crossings alike. Randomness is the engine's integer mulberry32 stream, so a template
 * and seed always give the same bytes. Ground no fort can walk to is filled with rock, and the result is checked
 * with the engine's own loader and flow fields: every fort and flag must be reachable from fort 0.
 */
import {
  MAX_FLAGS,
  MAX_SITES,
  buildFlowField,
  loadMap,
  UNREACHABLE,
  type Biome,
  type GameMap,
  type MapFile,
  type Tile,
} from "../../src/engine/index.js";

import { imageOf, Rand, nearbyTile, clearAround } from "./placement.js";
import { drawTerrain, type Ground } from "./terrain.js";
export { imageOf, Rand };
export interface Template {
  name: string;
  seed: number;
  /** Even, so no tile lies on the axis. */
  width: number;
  height: number;
  /** Forts, half a side: 2, 4 or 6. */
  players: 2 | 4 | 6;
  biome: Biome;
  /** `mirror` flips east–west; `rotate` turns the west half about the centre. */
  symmetry: "mirror" | "rotate";
  /** Flags (sectors) in all, even: 30 to 50 for a big map. */
  flags: number;
  /** A river down the middle and how many bridges and fords cross it (placed in pairs about the middle row). */
  river?: { bridges: number; fords: number };
  /** Cliff-ringed plateaus per half, each with two ramps and a turret. */
  plateaus?: number;
  /** Lakes per half. */
  lakes?: number;
  /** Rock clusters per half. */
  rocks?: number;
  /** Percent of the neutral sectors that get a vehicle factory; most of the rest get a robot factory. */
  vehicles?: number;
}
type Building = MapFile["buildings"][number];
function placement({ t, W, get, half, rand }: Ground) {
  // Placement: a west tile is free when it and its image are open and unclaimed. A factory's door is always the tile
  // below it (`loadMap`), so under a half turn its partner's door is not its door's image: both must be open.
  const claimed = new Set<number>();
  const open = (x: number, y: number) =>
    get(x, y) === "." && !claimed.has(y * W + x);
  const free = (x: number, y: number, door: boolean) => {
    const image = imageOf(t, x, y);
    if (x < 1 || x >= half || !open(x, y) || !open(image.x, image.y))
      return false;
    return !door || (open(x, y + 1) && open(image.x, image.y + 1));
  };
  const claim = (x: number, y: number, door: boolean) => {
    const image = imageOf(t, x, y);
    claimed.add(y * W + x).add(image.y * W + image.x);
    if (door) claimed.add((y + 1) * W + x).add((image.y + 1) * W + image.x);
  };
  const near = (x: number, y: number, radius: number, door: boolean) =>
    nearbyTile({ x, y }, radius, rand, (q) => free(q.x, q.y, door));

  const flags: Tile[] = [];
  const buildings: Building[] = [];
  const fortTiles: MapFile["forts"] = [];
  const pair = <T extends Tile>(item: T, list: T[]) => {
    list.push(item, { ...item, ...imageOf(t, item.x, item.y) });
  };
  return { free, claim, near, pair, flags, buildings, fortTiles };
}

type Placement = ReturnType<typeof placement>;

function placeHomes(
  { t, forts }: Ground,
  { free, claim, near, pair, flags, buildings, fortTiles }: Placement,
) {
  for (const [k, f] of forts.entries()) {
    claim(f.x, f.y, false);
    fortTiles.push(
      { seat: 2 * k, ...f },
      { seat: 2 * k + 1, ...imageOf(t, f.x, f.y) },
    );
    const home = { x: f.x + 5, y: f.y };
    if (!free(home.x, home.y, false)) return false;
    claim(home.x, home.y, false);
    pair(home, flags);
    const factory = near(f.x + 3, f.y + 3, 3, true);
    if (factory === undefined) return false;
    claim(factory.x, factory.y, true);
    pair<Building>({ kind: "robotFactory", ...factory }, buildings);
  }
  return true;
}

// The other flags: dart throwing with a shrinking spacing (Poisson-disc), at least 3 tiles from blocked ground.
function placeFlags(
  { t, half, H, spot, get }: Ground,
  { free, claim, pair, flags, fortTiles }: Placement,
) {
  const want = Math.min(t.flags, MAX_FLAGS) / 2;
  let spacing = Math.floor(Math.sqrt((half * H) / want));
  for (let tries = 0; flags.length / 2 < want && spacing > 3; tries++) {
    if (tries === 400) [tries, spacing] = [0, spacing - 1];
    const at = spot(3);
    if (!clearAround(get, at) || !free(at.x, at.y, false)) continue;
    const far = (o: Tile) =>
      (o.x - at.x) ** 2 + (o.y - at.y) ** 2 >= spacing * spacing;
    if (
      !flags.every(far) ||
      !fortTiles.every(far) ||
      !far(imageOf(t, at.x, at.y))
    )
      continue;
    claim(at.x, at.y, false);
    pair(at, flags);
  }
  // A template's flag count is a promise: a draw that could not fit them all is drawn again.
  return !(flags.length / 2 < want);
}

// A factory beside most neutral flags; turrets at the crossings and on the plateaus.
function placeStructures(
  { t, forts, rand }: Ground,
  { near, flags, buildings, fortTiles, pair, claim }: Placement,
  turrets: Tile[],
) {
  const homes = forts.length * 2;
  for (let i = homes; i < flags.length; i += 2) {
    const roll = rand.int(100);
    const kind =
      roll < (t.vehicles ?? 30)
        ? "vehicleFactory"
        : roll < 85
          ? "robotFactory"
          : undefined;
    const at = kind && near(flags[i]!.x, flags[i]!.y, 3, true);
    if (!kind || !at || buildings.length + fortTiles.length + 2 > MAX_SITES)
      continue;
    claim(at.x, at.y, true);
    pair({ kind, ...at }, buildings);
  }
  for (const guard of turrets) {
    const at = near(guard.x, guard.y, 3, false);
    if (!at || buildings.length + fortTiles.length + 2 > MAX_SITES) continue;
    claim(at.x, at.y, false);
    pair<Building>({ kind: "turret", ...at }, buildings);
  }
}

/** One attempt at a map; undefined when the drawn ground cannot join every fort. */
function attempt(t: Template, rand: Rand): MapFile | undefined {
  const terrainPlan = drawTerrain(t, rand);
  if (!terrainPlan) return;
  const { ground, turrets } = terrainPlan;
  const { grid, W, H } = ground;
  const sites = placement(ground);
  if (!placeHomes(ground, sites) || !placeFlags(ground, sites)) return;
  placeStructures(ground, sites, turrets);
  const { flags, buildings, fortTiles } = sites;
  const terrain = Array.from({ length: H }, (_, y) =>
    grid.slice(y * W, y * W + W).join(""),
  );
  return {
    name: t.name,
    width: W,
    height: H,
    terrain,
    flags,
    buildings,
    forts: fortTiles,
    biome: t.biome,
  };
}

/** Why a map fails the generator's checks: a fort or flag fort 0 cannot walk to; undefined when it passes. */
export function connectivityFault(map: GameMap): string | undefined {
  const fort = map.sites.find(
    (site) => site.kind === "fort" && site.seat === 0,
  )!;
  const field = buildFlowField(map, fort.y * map.width + fort.x);
  for (const site of map.sites)
    if (
      site.kind === "fort" &&
      field.cost(site.y * map.width + site.x) === UNREACHABLE
    )
      return `fort ${site.seat} is cut off`;
  for (const [index, flag] of map.flags.entries())
    if (field.cost(flag.y * map.width + flag.x) === UNREACHABLE)
      return `flag ${index} is cut off`;
  return undefined;
}

/** Generates the template's map: the first of up to 32 attempts that loads and joins everything. */
export function generate(template: Template): MapFile {
  const { width, height, players, flags } = template;
  if (width % 2 !== 0) throw new Error("width: even");
  if (flags % 2 !== 0 || flags > MAX_FLAGS)
    throw new Error(`flags: even, at most ${MAX_FLAGS}`);
  if (![2, 4, 6].includes(players)) throw new Error("players: 2, 4 or 6");
  if (height < 16 * (players / 2))
    throw new Error("height: 16 rows per fort a side");
  const rand = new Rand(template.seed >>> 0);
  for (let tries = 0; tries < 32; tries++) {
    const file = attempt(template, rand);
    if (file === undefined) continue;
    try {
      if (connectivityFault(loadMap(file)) === undefined) return file;
    } catch {
      // A drawn map the loader refuses (two forts sharing a home sector, say): draw again.
    }
  }
  throw new Error(`${template.name}: no valid map in 32 attempts`);
}

/** The map file as JSON with one terrain row, flag, building or fort per line. */
export function formatMap(file: MapFile): string {
  const line = (value: unknown) =>
    JSON.stringify(value)
      .replace(/([{,])"/g, '$1 "')
      .replace(/:/g, ": ")
      .replace(/}$/, " }");
  const list = (items: readonly unknown[]) =>
    `[\n${items.map((item) => `    ${line(item)}`).join(",\n")}\n  ]`;
  const { terrain, flags, buildings, forts, lanes, camps, ...rest } = file;
  const head = Object.entries(rest).map(
    ([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  );
  // A lane map's lanes and camps follow; a map without lanes keeps its bytes. Lanes nest, so they are spelled out
  // the way Prettier prints them, a tile to a line.
  const nested = (value: unknown) =>
    JSON.stringify(value, null, 2)
      .replace(
        /\{\n\s*"x": (\d+),\n\s*"y": (\d+)\n\s*\}/g,
        '{ "x": $1, "y": $2 }',
      )
      .replace(/\n/g, "\n  ");
  const tail = [
    ...(lanes ? [`  "lanes": ${nested(lanes)}`] : []),
    ...(camps ? [`  "camps": ${list(camps)}`] : []),
  ];
  return `{\n${head.join(",\n")},\n  "terrain": [\n${terrain.map((row) => `    ${JSON.stringify(row)}`).join(",\n")}\n  ],\n  "flags": ${list(flags)},\n  "buildings": ${list(buildings)},\n  "forts": ${list(forts)}${tail.map((part) => `,\n${part}`).join("")}\n}\n`;
}
