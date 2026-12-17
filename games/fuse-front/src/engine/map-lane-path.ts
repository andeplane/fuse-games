/** Lane routes use the same tile costs and blocked-corner checks as moving units. */
import { buildFlowField, canEnterTile, UNREACHABLE } from "./flow.js";
import { clamp } from "./math.js";
import {
  type Tile,
  type GameMap,
  type Lane,
  MAX_WAYPOINTS,
  LANE_BASE_REACH,
  abs,
  traceLine,
} from "./map-schema.js";
import { isFactory } from "./map-sites.js";
import { isList, fail, type Claims } from "./map-input.js";

/** Whether any tile of `mask` lies within `reach` tiles (either axis) of `spot`. */
export function within(
  map: GameMap,
  mask: Uint8Array,
  spot: Tile,
  reach: number,
) {
  const top = clamp(spot.y - reach, 0, map.height - 1),
    bottom = clamp(spot.y + reach, 0, map.height - 1);
  const left = clamp(spot.x - reach, 0, map.width - 1),
    right = clamp(spot.x + reach, 0, map.width - 1);
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++)
      if (mask[y * map.width + x]) return true;
  return false;
}

export type LaneMap = GameMap & { lanes: Lane[]; camps: Tile[] };

export function laneGround(map: LaneMap, open: Uint8Array, claims: Claims) {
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
    map.sites.filter((s) => isFactory(s.kind)).map((s) => index(s.door)),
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

export type LaneGround = ReturnType<typeof laneGround>;

/** Mark every crossed tile, reject blocked corners and require progress between both sets of forts. */
function checkSegment(
  ground: LaneGround,
  mine: Uint8Array,
  path: Tile[],
  i: number,
  at: string,
) {
  const { cost, width, isWalkable } = ground;
  const from = path[i - 1]!,
    point = path[i]!;
  const walks = traceLine(from, point, (x, y, dx, dy) => {
    mine[y * width + x] = 1;
    return canEnterTile(isWalkable, x, y, dx, dy);
  });
  if (!walks) fail(`${at}: the straight way from waypoint ${i - 1} is blocked`);
  if (cost(0, point) <= cost(0, from) || cost(1, point) >= cost(1, from))
    fail(
      `${at}: not further from team 0's fort and nearer team 1's than waypoint ${i - 1}`,
    );
}

function tracePath(ground: LaneGround, path: Tile[], label: string) {
  const { open, index, cost } = ground;
  const mine = new Uint8Array(open.length);
  for (const [i, point] of path.entries()) {
    const at = `${label} waypoint ${i}`;
    if (!open[index(point)])
      fail(`${at}: (${point.x}, ${point.y}) is not walkable`);
    if (cost(0, point) === UNREACHABLE) fail(`${at}: no fort walks to it`);
    if (i === 0) continue;
    checkSegment(ground, mine, path, i, at);
  }
  return mine;
}

export function readPath(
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
