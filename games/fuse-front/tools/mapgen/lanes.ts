/**
 * Lane maps (design v3): a square map with team 0's base in the south-west corner and team 1's in the north-east, the
 * east half the west half turned about the centre. One mid lane runs corner to corner, or three lanes: top up the
 * west edge and along the north, bot (top's image) along the south and up the east edge. A river runs the other
 * diagonal, bridged where top and bot cross it, forded at mid and once in each half's jungle. The ground between the
 * lanes is jungle: rock clumps thrown Poisson-disc style, and sectors whose flags each get a robot or vehicle factory
 * and a neutral camp slot. Each lane side gets two towers and a gate turret slot. Like `generate`, it is a pure
 * function of the template, checked by the engine's loader (lanes, slots and symmetry) and flow fields.
 */
import {
  STEPS_PER_SECOND,
  STRAIGHT,
  TILE,
  UNITS,
  buildFlowField,
  MapError,
  loadMap,
  type Biome,
  type GameMap,
  type Lane,
  type LaneSide,
  type MapFile,
  type Tile,
} from "../../src/engine/index.js";
import { connectivityFault } from "./generate.js";
import { Rand, nearbyTile, clearAround } from "./placement.js";
import {
  laneTerrain,
  at,
  INSET,
  BASE,
  HALF_WIDTH,
  type Layout,
  type Distances,
} from "./lane-terrain.js";

export interface LaneTemplate {
  name: string;
  seed: number;
  /** The square's side, even. */
  size: number;
  /** Forts, half a side: 2, 4 or 6. */
  players: 2 | 4 | 6;
  biome: Biome;
  /** 1: mid alone; 3: top, mid and bot. */
  lanes: 1 | 3;
  /** Jungle sectors in all, even. */
  jungle: number;
  /** Percent of the jungle factories that build vehicles. */
  vehicles: number;
}
/** Where a side's outer tower, inner tower and gate stand, as a fraction of its lane's length from its own base. */
const SLOTS = [0.4, 0.22, 0] as const;
function placement({ N, get, image }: Layout, rand: Rand) {
  // Placement: a tile is free when it and its image are open and unclaimed (and their doors, for a factory).
  const claimed = new Set<number>();
  const open = (x: number, y: number) =>
    get(x, y) === "." && !claimed.has(y * N + x);
  const free = (p: Tile, door: boolean) => {
    const q = image(p);
    return (
      open(p.x, p.y) &&
      open(q.x, q.y) &&
      (!door || (open(p.x, p.y + 1) && open(q.x, q.y + 1)))
    );
  };
  const claim = (p: Tile, door: boolean) => {
    for (const q of [p, image(p)]) {
      claimed.add(q.y * N + q.x);
      if (door) claimed.add((q.y + 1) * N + q.x);
    }
  };
  const near = (p: Tile, radius: number, door: boolean) =>
    nearbyTile(p, radius, rand, (q) => free(q, door));
  const flags: Tile[] = [],
    camps: Tile[] = [];
  const buildings: MapFile["buildings"] = [];
  const forts: MapFile["forts"] = [];
  return { flags, camps, buildings, forts, free, claim, near };
}
type Placement = ReturnType<typeof placement>;

function placeHomes(
  { homes, image }: Layout,
  { forts, flags, free, claim }: Placement,
) {
  for (const [k, fort] of homes.entries()) {
    const home = at(fort, 2, -2);
    if (!free(fort, false) || !free(home, false)) return false;
    claim(fort, false);
    claim(home, false);
    forts.push({ seat: 2 * k, ...fort }, { seat: 2 * k + 1, ...image(fort) });
    flags.push(home, image(home));
  }
  return true;
}

// Each lane side's slots: team 0's drawn beside its lane, team 1's the image of team 0's on the image lane.
function placeTowers(
  { paths, image }: Layout,
  { traced }: Distances,
  { claim, near }: Placement,
) {
  const sides = traced.map((tiles, lane) =>
    SLOTS.map((fraction, i) => {
      const index = Math.round(fraction * (tiles.length - 1));
      const p = tiles[index]!,
        q = tiles[Math.min(index + 1, tiles.length - 1)]!;
      // Beside the path, across its direction, towers alternating sides.
      const sign = (lane + i) % 2 === 0 ? 1 : -1;
      const beside = at(
        p,
        -Math.sign(q.y - p.y) * 2 * sign,
        Math.sign(q.x - p.x) * 2 * sign,
      );
      const slot = near(beside, 2, false);
      if (slot !== undefined) claim(slot, false);
      return slot;
    }),
  );
  if (sides.some((slots) => slots.includes(undefined))) return;
  const sideOf = ([outer, inner, gate]: Tile[]): LaneSide => ({
    towers: [outer!, inner!],
    gate: gate!,
  });
  const lanes: Lane[] = paths.map(([name, path], lane) => {
    const twin = sides[paths.length - 1 - lane] as Tile[];
    return {
      name,
      path,
      sides: [sideOf(sides[lane] as Tile[]), sideOf(twin.map(image))],
    };
  });
  return lanes;
}

// Jungle flags: darts with a shrinking spacing (Poisson-disc) inside the lane ring, clear of lanes, bases, rocks and water.
function jungleFlags(
  t: LaneTemplate,
  rand: Rand,
  { N, image, get }: Layout,
  { laneNear, nearBase }: Distances,
  { free, claim }: Placement,
) {
  const want = t.jungle / 2;
  let spacing = Math.floor(Math.sqrt((N * N) / 2 / want));
  const jungle: Tile[] = [];
  for (let tries = 0; jungle.length < want && spacing > 6; tries++) {
    if (tries === 400) [tries, spacing] = [0, spacing - 1];
    const p = {
      x: rand.range(INSET + 1, N / 2 - 1),
      y: rand.range(INSET + 1, N - 2 - INSET),
    };
    const far = (o: Tile) =>
      (o.x - p.x) ** 2 + (o.y - p.y) ** 2 >= spacing * spacing;
    if (
      !free(p, false) ||
      !clearAround(get, p) ||
      laneNear(p, HALF_WIDTH + 4) ||
      nearBase(p, BASE + 8)
    )
      continue;
    if (!jungle.every(far) || !jungle.map(image).every(far) || !far(image(p)))
      continue;
    claim(p, false);
    jungle.push(p);
  }
  if (jungle.length < want) return;
  return jungle;
}

function placeCamps(
  t: LaneTemplate,
  rand: Rand,
  { image }: Layout,
  { near, claim, flags, buildings, camps }: Placement,
  jungle: Tile[],
) {
  for (const flag of jungle) {
    const kind = rand.int(100) < t.vehicles ? "vehicleFactory" : "robotFactory";
    const factory = near(flag, 3, true);
    if (factory === undefined) return false;
    claim(factory, true);
    const camp = near(flag, 4, false);
    if (camp === undefined) return false;
    claim(camp, false);
    flags.push(flag, image(flag));
    buildings.push({ kind, ...factory }, { kind, ...image(factory) });
    camps.push(camp, image(camp));
  }
  return true;
}

/** One attempt; undefined when the draw cannot place everything. */
function attempt(t: LaneTemplate, rand: Rand): MapFile | undefined {
  const terrainPlan = laneTerrain(t, rand);
  if (!terrainPlan) return;
  const { layout, distances } = terrainPlan;
  const { grid, N } = layout;
  const sites = placement(layout, rand);
  if (!placeHomes(layout, sites)) return;
  const lanes = placeTowers(layout, distances, sites);
  if (!lanes) return;
  const jungle = jungleFlags(t, rand, layout, distances, sites);
  if (!jungle || !placeCamps(t, rand, layout, sites, jungle)) return;
  const { flags, buildings, forts, camps } = sites;
  return {
    name: t.name,
    width: N,
    height: N,
    biome: t.biome,
    symmetry: "rotate",
    terrain: Array.from({ length: N }, (_, y) =>
      grid.slice(y * N, y * N + N).join(""),
    ),
    flags,
    buildings,
    forts,
    lanes,
    camps,
  };
}

/** Generates the template's lane map: the first of up to 32 attempts the loader accepts and that joins everything. */
export function generateLanes(template: LaneTemplate): MapFile {
  const { size, players, jungle } = template;
  if (size % 2 !== 0 || size < 96) throw new Error("size: even, at least 96");
  if (jungle % 2 !== 0 || jungle < 2)
    throw new Error("jungle: even, at least 2");
  if (![2, 4, 6].includes(players)) throw new Error("players: 2, 4 or 6");
  if (template.lanes !== 1 && template.lanes !== 3)
    throw new Error("lanes: 1 or 3");
  const rand = new Rand(template.seed >>> 0);
  for (let tries = 0; tries < 32; tries++) {
    const file = attempt(template, rand);
    if (file === undefined) continue;
    try {
      if (connectivityFault(loadMap(file)) === undefined) return file;
    } catch (error) {
      if (!(error instanceof MapError)) throw error;
      // A draw the loader refuses (a camp that fell in the next sector, say): draw again.
    }
  }
  throw new Error(`${template.name}: no valid lane map in 32 attempts`);
}

/** Seconds a grunt takes to walk a lane end to end, waypoint to waypoint along the engine's flow fields. */
export function laneWalkSeconds(map: GameMap, lane: Readonly<Lane>): number {
  let cost = 0;
  for (let i = 1; i < lane.path.length; i++) {
    const [a, b] = [lane.path[i - 1]!, lane.path[i]!];
    cost += buildFlowField(map, b.y * map.width + b.x).cost(
      a.y * map.width + a.x,
    );
  }
  return (cost * TILE) / STRAIGHT / UNITS.grunt.speed / STEPS_PER_SECOND;
}
