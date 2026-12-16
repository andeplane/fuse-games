import { buildFlowField, canEnterTile, UNREACHABLE } from "./flow.js";
import { clamp } from "./math.js";
import {
  type Tile,
  LANE_NAMES,
  type LaneName,
  type Symmetry,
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

function readPath(
  ground: LaneGround,
  value: Record<string, unknown>,
  label: string,
) {
  const { tile, open, index, cost, width, isWalkable, nearBase } = ground;
  if (!isList(value.path, 2, MAX_WAYPOINTS))
    return fail(`${label}: 2 to ${MAX_WAYPOINTS} waypoints`);
  const path = value.path.map((each, i) =>
    tile(each, `${label} waypoint ${i}`),
  );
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
  if (!nearBase(path[0]!, 0) || !nearBase(path[path.length - 1]!, 1))
    fail(
      `${label}: runs from a team 0 fort to a team 1 fort, ${LANE_BASE_REACH} tiles from each`,
    );
  return { path, mine };
}

function readSide(
  ground: LaneGround,
  mine: Uint8Array,
  label: string,
  side: unknown,
  team: number,
): LaneSide {
  const { map, tile, claim, isOpen, cost, nearBase, blocksDoor } = ground;
  const of = `${label} team ${team}`;
  if (!isRecord(side) || !isList(side.towers, TOWERS_PER_SIDE, TOWERS_PER_SIDE))
    return fail(`${of}: ${TOWERS_PER_SIDE} towers and a gate`);
  let before = UNREACHABLE;
  const slots = [...side.towers, side.gate].map((each, i) => {
    const at = i < TOWERS_PER_SIDE ? `${of} tower ${i}` : `${of} gate`;
    const spot = tile(each, at);
    if (!isOpen(spot)) fail(`${at}: (${spot.x}, ${spot.y}) is not open ground`);
    if (!within(map, mine, spot, LANE_SLOT_REACH))
      fail(`${at}: more than ${LANE_SLOT_REACH} tiles from its lane`);
    if (cost(team, spot) >= cost(1 - team, spot))
      fail(`${at}: on the other team's side`);
    if (cost(team, spot) >= before)
      fail(`${at}: not nearer its base than the slot before`);
    if (i === TOWERS_PER_SIDE && !nearBase(spot, team))
      fail(`${at}: more than ${LANE_BASE_REACH} tiles from its team's forts`);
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

function readCamps(ground: LaneGround, raw: Record<string, unknown>) {
  const { map, onLanes, tile, claim, index, isOpen, blocksDoor } = ground;
  if (!isList(raw.camps, 0, MAX_FLAGS))
    return fail(`camps: a list of at most ${MAX_FLAGS}`);
  const camps = new Array<number>(map.flags.length).fill(0);
  const factories = [...camps];
  for (const [i, value] of raw.camps.entries()) {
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

function checkLaneSymmetry(
  map: GameMap,
  symmetry: Symmetry,
  image: (t: Tile) => Tile,
  key: (t: Tile) => number,
) {
  const keysOf = (tiles: readonly Tile[]) => tiles.map(key).join();
  const slots = (side: LaneSide | undefined, turn: boolean) =>
    side === undefined
      ? ""
      : keysOf([...side.towers, side.gate].map(turn ? image : (t) => t));
  for (const lane of map.lanes) {
    const path = keysOf(lane.path.map(image).reverse());
    // A half turn swaps top and bot; a mirror keeps each lane's name.
    const name =
      symmetry === "mirror" || lane.name === "mid"
        ? lane.name
        : lane.name === "top"
          ? "bot"
          : "top";
    const twin = map.lanes.find((other) => keysOf(other.path) === path);
    if (
      twin?.name !== name ||
      [0, 1].some(
        (team) =>
          slots(lane.sides[team], true) !== slots(twin.sides[1 - team], false),
      )
    )
      fail(`symmetry: the ${lane.name} lane has no image`);
  }
}

/** Checks the map is its own image under `symmetry`, seat 2k's fort and side matching seat 2k + 1's. */
export function checkSymmetry(map: GameMap, symmetry: unknown): void {
  if (symmetry !== "mirror" && symmetry !== "rotate")
    return fail("symmetry: mirror or rotate");
  const { width, height } = map;
  const image = (t: Tile): Tile =>
    symmetry === "mirror"
      ? { x: width - 1 - t.x, y: t.y }
      : { x: width - 1 - t.x, y: height - 1 - t.y };
  const key = (t: Tile) => t.y * width + t.x;
  const where = (t: Tile) => `(${t.x}, ${t.y})`;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const to = image({ x, y });
      if (map.terrain[y]![x] !== map.terrain[to.y]![to.x])
        fail(`symmetry: terrain at ${where({ x, y })} differs from its image`);
    }
  for (const [label, list] of [
    ["flag", map.flags],
    ["camp", map.camps],
  ] as const) {
    const keys = new Set(list.map(key));
    for (const t of list)
      if (!keys.has(key(image(t))))
        fail(`symmetry: the ${label} at ${where(t)} has no image`);
  }
  const sites = new Map(map.sites.map((s) => [key(s), s]));
  for (const site of map.sites) {
    const other = sites.get(key(image(site)));
    if (
      other?.kind !== site.kind ||
      (site.kind === "fort" && other.seat !== (site.seat ^ 1))
    )
      fail(`symmetry: the ${site.kind} at ${where(site)} has no image`);
  }
  checkLaneSymmetry(map, symmetry, image, key);
}
