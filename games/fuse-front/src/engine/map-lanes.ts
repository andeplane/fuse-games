import { buildFlowField, canEnterTile, UNREACHABLE } from "./flow.js";
import { clamp } from "./math.js";
import {
  type Tile,
  LANE_NAMES,
  type LaneName,
  type LaneSide,
  type Lane,
  type GameMap,
  MAX_FLAGS,
  MAX_WAYPOINTS,
  TOWERS_PER_SIDE,
  LANE_BASE_REACH,
  LANE_SLOT_REACH,
  LANE_CLEAR,
  abs,
  traceLine,
} from "./map-schema.js";
import { isList, isRecord, fail, type Claims } from "./map-input.js";

/** Whether any tile of `mask` lies within `reach` tiles (either axis) of `spot`. */
function within(map: GameMap, mask: Uint8Array, spot: Tile, reach: number) {
  const top = clamp(spot.y - reach, 0, map.height - 1),
    bottom = clamp(spot.y + reach, 0, map.height - 1);
  const left = clamp(spot.x - reach, 0, map.width - 1),
    right = clamp(spot.x + reach, 0, map.width - 1);
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++)
      if (mask[y * map.width + x]) return true;
  return false;
}

type LaneMap = GameMap & { lanes: Lane[]; camps: Tile[] };

function laneGround(map: LaneMap, open: Uint8Array, claims: Claims) {
  const { width } = map;
  const index = (spot: Tile) => spot.y * width + spot.x;
  const isOpen = (spot: Tile) => map.terrain[spot.y]![spot.x] === ".";
  const isWalkable = (x: number, y: number) => open[y * width + x] === 1;
  const fields = [0, 1].map((seat) => {
    const fort = map.sites.find((s) => s.kind === "fort" && s.seat === seat)!;
    return buildFlowField(map, index(fort));
  });
  const cost = (team: number, spot: Tile) => fields[team]!.cost(index(spot));
  const nearBase = (spot: Tile, team: number) =>
    map.sites.some(
      (s) =>
        s.kind === "fort" &&
        s.seat % 2 === team &&
        abs(s.x - spot.x) <= LANE_BASE_REACH &&
        abs(s.y - spot.y) <= LANE_BASE_REACH,
    );
  const onLanes = new Uint8Array(open.length);
  // No slot or camp may stand on a factory's door.
  const doors = new Set(
    map.sites
      .filter((s) => s.kind.endsWith("Factory"))
      .map((s) => index(s.door)),
  );
  const blocksDoor = (spot: Tile, at: string) =>
    doors.has(index(spot)) &&
    fail(`${at}: (${spot.x}, ${spot.y}) is a factory's door`);
  return {
    map,
    width,
    open,
    index,
    isOpen,
    isWalkable,
    cost,
    nearBase,
    onLanes,
    blocksDoor,
    tile: claims.tile,
    claim: claims.claim,
  };
}

type LaneGround = ReturnType<typeof laneGround>;

function tracePath(ground: LaneGround, path: Tile[], label: string) {
  const { open, index, cost, width, isWalkable } = ground;
  const mine = new Uint8Array(open.length);
  for (const [i, point] of path.entries()) {
    const at = `${label} waypoint ${i}`;
    if (!open[index(point)])
      fail(`${at}: (${point.x}, ${point.y}) is not walkable`);
    if (cost(0, point) === UNREACHABLE) fail(`${at}: no fort walks to it`);
    if (i === 0) continue;
    const from = path[i - 1]!;
    const walks = traceLine(from, point, (x, y, dx, dy) => {
      mine[y * width + x] = 1;
      return canEnterTile(isWalkable, x, y, dx, dy);
    });
    if (!walks)
      fail(`${at}: the straight way from waypoint ${i - 1} is blocked`);
    if (cost(0, point) <= cost(0, from) || cost(1, point) >= cost(1, from))
      fail(
        `${at}: not further from team 0's fort and nearer team 1's than waypoint ${i - 1}`,
      );
  }
  return mine;
}

function readPath(
  ground: LaneGround,
  value: Record<string, unknown>,
  label: string,
) {
  const { tile, nearBase } = ground;
  if (!isList(value.path, 2, MAX_WAYPOINTS))
    return fail(`${label}: 2 to ${MAX_WAYPOINTS} waypoints`);
  const path = value.path.map((each, i) =>
    tile(each, `${label} waypoint ${i}`),
  );
  const mine = tracePath(ground, path, label);
  if (!nearBase(path[0]!, 0) || !nearBase(path[path.length - 1]!, 1))
    fail(
      `${label}: runs from a team 0 fort to a team 1 fort, ${LANE_BASE_REACH} tiles from each`,
    );
  return { path, mine };
}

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

function readLane(ground: LaneGround, number: number, value: unknown) {
  const { map, onLanes } = ground;
  const label = `lane ${number}`;
  if (
    !isRecord(value) ||
    !(LANE_NAMES as readonly unknown[]).includes(value.name)
  )
    return fail(`${label}: named ${LANE_NAMES.join(", ")}`);
  const name = value.name as LaneName;
  if (map.lanes.some((lane) => lane.name === name))
    fail(`${label}: a second ${name} lane`);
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
  const factories = [...camps];
  for (const [i, value] of raw.camps.entries()) {
    const { sector, spot } = readCamp(ground, value, i);
    camps[sector]!++;
    map.camps.push(spot);
  }
  for (const site of map.sites)
    if (site.kind === "robotFactory" || site.kind === "vehicleFactory")
      factories[site.sector]!++;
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
