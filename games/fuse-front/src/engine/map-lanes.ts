import { UNREACHABLE } from "./flow.js";
import {
  type Tile,
  LANE_NAMES,
  type LaneName,
  type LaneSide,
  type Lane,
  type GameMap,
  MAX_FLAGS,
  TOWERS_PER_SIDE,
  LANE_BASE_REACH,
  LANE_SLOT_REACH,
  LANE_CLEAR,
} from "./map-schema.js";
import { isList, isRecord, fail, type Claims } from "./map-input.js";
import {
  type LaneGround,
  type LaneMap,
  laneGround,
  within,
  readPath,
} from "./map-lane-path.js";
import { isFactory } from "./map-sites.js";

function checkSlot(
  ground: LaneGround,
  mine: Uint8Array,
  spot: Tile,
  {
    team,
    before,
    at,
    gate,
  }: { team: number; before: number; at: string; gate: boolean },
) {
  const { map, isOpen, cost, nearBase } = ground;
  if (!isOpen(spot)) fail(`${at}: (${spot.x}, ${spot.y}) is not open ground`);
  if (!within(map, mine, spot, LANE_SLOT_REACH))
    fail(`${at}: more than ${LANE_SLOT_REACH} tiles from its lane`);
  if (cost(team, spot) >= cost(1 - team, spot))
    fail(`${at}: on the other team's side`);
  if (cost(team, spot) >= before)
    fail(`${at}: not nearer its base than the slot before`);
  if (gate && !nearBase(spot, team))
    fail(`${at}: more than ${LANE_BASE_REACH} tiles from its team's forts`);
}

function readSide(
  ground: LaneGround,
  mine: Uint8Array,
  label: string,
  side: unknown,
  team: number,
): LaneSide {
  const { tile, claim, cost, blocksDoor } = ground;
  const of = `${label} team ${team}`;
  if (!isRecord(side) || !isList(side.towers, TOWERS_PER_SIDE, TOWERS_PER_SIDE))
    return fail(`${of}: ${TOWERS_PER_SIDE} towers and a gate`);
  let before = UNREACHABLE;
  const slots = [...side.towers, side.gate].map((each, i) => {
    const at = i < TOWERS_PER_SIDE ? `${of} tower ${i}` : `${of} gate`;
    const spot = tile(each, at);
    checkSlot(ground, mine, spot, {
      team,
      before,
      at,
      gate: i === TOWERS_PER_SIDE,
    });
    before = cost(team, spot);
    blocksDoor(spot, at);
    claim(spot, at);
    return spot;
  });
  return {
    towers: slots.slice(0, TOWERS_PER_SIDE),
    gate: slots[TOWERS_PER_SIDE]!,
  };
}

function laneDescription(
  value: unknown,
  label: string,
  lanes: readonly Lane[],
) {
  if (
    !isRecord(value) ||
    !(LANE_NAMES as readonly unknown[]).includes(value.name)
  )
    return fail(`${label}: named ${LANE_NAMES.join(", ")}`);
  const name = value.name as LaneName;
  if (lanes.some((lane) => lane.name === name))
    fail(`${label}: a second ${name} lane`);
  return { name, value };
}

function readLane(ground: LaneGround, number: number, raw: unknown) {
  const { map, onLanes } = ground;
  const label = `lane ${number}`;
  const { name, value } = laneDescription(raw, label, map.lanes);
  const { path, mine } = readPath(ground, value, label);
  if (!isList(value.sides, 2, 2)) return fail(`${label}: a side per team`);
  const sides = value.sides.map((side, team) =>
    readSide(ground, mine, label, side, team),
  );
  for (let at = 0; at < mine.length; at++) onLanes[at]! |= mine[at]!;
  map.lanes.push({ name, path, sides });
}

function checkJungleFlags({ map, onLanes }: LaneGround) {
  for (const [i, flag] of map.flags.entries())
    if (
      map.sectorKinds[i] === "jungle" &&
      within(map, onLanes, flag, LANE_CLEAR)
    )
      fail(`flag ${i}: (${flag.x}, ${flag.y}) is on lane ground`);
}

function readCamp(ground: LaneGround, value: unknown, i: number) {
  const { map, onLanes, tile, claim, index, isOpen, blocksDoor } = ground;
  const spot = tile(value, `camp ${i}`);
  if (!isOpen(spot))
    fail(`camp ${i}: (${spot.x}, ${spot.y}) is not open ground`);
  if (within(map, onLanes, spot, LANE_CLEAR))
    fail(`camp ${i}: (${spot.x}, ${spot.y}) is on lane ground`);
  blocksDoor(spot, `camp ${i}`);
  claim(spot, `camp ${i}`);
  const sector = map.sectorOf[index(spot)]!;
  if (map.sectorKinds[sector] !== "jungle")
    fail(`camp ${i}: not in a jungle sector`);
  return { sector, spot };
}

function readCamps(ground: LaneGround, raw: Record<string, unknown>) {
  const { map } = ground;
  if (!isList(raw.camps, 0, MAX_FLAGS))
    return fail(`camps: a list of at most ${MAX_FLAGS}`);
  const camps = new Array<number>(map.flags.length).fill(0);
  for (const [i, value] of raw.camps.entries()) {
    const { sector, spot } = readCamp(ground, value, i);
    camps[sector]!++;
    map.camps.push(spot);
  }
  validateJungle(map, camps);
}

function validateJungle(map: GameMap, camps: number[]) {
  const factories = new Array<number>(map.flags.length).fill(0);
  for (const site of map.sites)
    if (isFactory(site.kind)) factories[site.sector]!++;
  for (const [sector, kind] of map.sectorKinds.entries())
    if (kind === "jungle" && (camps[sector] !== 1 || factories[sector] === 0))
      fail(`sector ${sector}: a jungle sector holds one camp and a factory`);
}

/**
 * Validates a lane map's lanes and camps into `map` (see `Lane`). Order is measured with the engine's own flow fields
 * from the forts of seats 0 and 1: along a path each waypoint is further from team 0's fort and nearer team 1's, and a
 * side's slots run from the front line to its base, all nearer its own fort than the enemy's.
 */
export function readLanes(
  map: LaneMap,
  raw: Record<string, unknown>,
  open: Uint8Array,
  claims: Claims,
): void {
  const ground = laneGround(map, open, claims);
  const lanes = raw.lanes;
  if (!isList(lanes, 1, LANE_NAMES.length))
    return fail(`lanes: 1 to ${LANE_NAMES.length}`);
  for (const [number, value] of lanes.entries())
    readLane(ground, number, value);
  checkJungleFlags(ground);
  readCamps(ground, raw);
}
