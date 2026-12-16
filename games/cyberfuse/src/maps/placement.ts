import { tileX, tileY } from "../sim/space.js";
import { TILE_WIDTH, TILE_HEIGHT } from "../sim/types.js";
import { PROP_DEFS, PICKUP_SPRITES, type Mission } from "../campaign/index.js";
import {
  COLORS,
  DOOR,
  FLOOR,
  ROOM,
  SIZE,
  WALL,
  access,
  at,
  tile,
  type Color,
  type DosRandom,
  type Geometry,
  type Point,
} from "./layout.js";

export interface PlacedProp extends Point {
  pixelX: number;
  pixelY: number;
  kind: string;
  objectIndex: number;
  hp: number;
  impassable: boolean;
  w: number;
  h: number;
  objectFlags: number;
}
export interface PlacedItem extends Point {
  kind: "core" | "reactor" | "hostage" | "medkit";
  objectiveIndex: number;
  sprite: number;
  hp: number;
  solid: boolean;
  objectFlags: number;
  pixelX: number;
  pixelY: number;
}
const NAMES = [
  "barrel2",
  "box",
  "box2",
  "cabinet",
  "plant",
  "table",
  "chair",
  "rod",
  "skullbarrel_wood",
  "barrel_wood",
  "graybox",
  "greenbox",
  "ogrestatue",
  "woodtable_candle",
  "woodtable",
  "tree",
  "bookshelf",
  "woodenbox",
  "clothedtable",
  "steeltable",
  "autumntree",
  "greentree",
  "box3",
  "safe",
  "redbox",
  "labtable",
  "terminal",
  "barrel",
  "rocket",
  "egg",
  "bloodstain",
  "wall_skull",
  "bone_n_blood",
  "bullet_marks",
  "skull",
  "blood",
  "scratch",
  "wall_stuff",
  "wall_goo",
  "goo",
];

const blockedOffsets = [
  1,
  -1,
  SIZE,
  -SIZE,
  SIZE + 1,
  SIZE - 1,
  -SIZE + 1,
  -SIZE - 1,
];

const PROP_RULE = {
  solid: 2,
  roomOnly: 16,
  outsideRoom: 32,
  clearBelow: 64,
  oneWall: 128,
  againstWall: 256,
  isolated: 512,
  wallMounted: 32768,
} as const;
const RESERVED = 4096;

function fitsTile(cells: Uint16Array, i: number, flags: number) {
  const kind = tile(cells[i]!);
  if (cells[i]! & RESERVED) return false;
  if (flags & PROP_RULE.roomOnly && kind !== ROOM) return false;
  if (flags & PROP_RULE.outsideRoom && kind === ROOM) return false;
  if (flags & PROP_RULE.wallMounted && tile(cells[i - SIZE]!) !== WALL)
    return false;
  return (
    !(flags & PROP_RULE.clearBelow) ||
    [ROOM, FLOOR].includes(tile(cells[i + SIZE]!))
  );
}

function fitsWalls(i: number, flags: number, blocked: (i: number) => boolean) {
  const walls = blockedOffsets.slice(0, 4).filter((d) => blocked(i + d)).length;
  if (flags & PROP_RULE.oneWall && walls !== 1) return false;
  if (flags & PROP_RULE.againstWall && walls === 0) return false;
  return (
    !(flags & PROP_RULE.isolated) || !blockedOffsets.some((d) => blocked(i + d))
  );
}

function placementGrid(map: Geometry) {
  const occupied = new Set<number>();
  const { cells, triggers } = map;
  const blocked = (i: number) => i < 0 || i >= cells.length || map.blocked(i);
  const available = (i: number) =>
    !blocked(i) && !triggers.has(i) && !occupied.has(i);

  function propAt(
    x: number,
    y: number,
    objectIndex: number,
  ): PlacedProp | undefined {
    const def = PROP_DEFS[objectIndex];
    if (!def) return;
    const f = def.flags,
      i = at(x, y);
    if (!available(i) || !fitsTile(cells, i, f) || !fitsWalls(i, f, blocked))
      return;
    if (f & PROP_RULE.clearBelow) cells[i] = cells[i]! | RESERVED;
    const pixelY =
      y * TILE_HEIGHT + (f & PROP_RULE.wallMounted ? -1 : TILE_HEIGHT / 2);
    occupied.add(at(x, tileY(pixelY)));
    return {
      x,
      y,
      pixelX: x * TILE_WIDTH + TILE_WIDTH / 2,
      pixelY,
      kind: NAMES[objectIndex]!,
      objectIndex,
      hp: def.hp,
      impassable: !!(f & PROP_RULE.solid),
      w: def.halfWidth,
      h: def.halfHeight,
      objectFlags: f,
    };
  }

  return { available, blocked, occupied, propAt };
}

type PlacementGrid = ReturnType<typeof placementGrid>;
type ObjectiveSite = {
  high: boolean;
  low: boolean;
  index: number;
  objectiveIndex: number;
};

function objectivePlacer(
  map: Geometry,
  { occupied, blocked, propAt }: PlacementGrid,
  rng: DosRandom,
) {
  const { cells } = map;
  const wallAt = (px: number, py: number) => blocked(at(tileX(px), tileY(py)));

  function collect({
    high,
    low,
    index,
    objectiveIndex,
  }: ObjectiveSite): PlacedItem | undefined {
    const px =
        (SIZE - map.width) * (TILE_WIDTH / 2) +
        rng.next(map.width * TILE_WIDTH),
      py =
        (SIZE - map.height) * (TILE_HEIGHT / 2) +
        rng.next(map.height * TILE_HEIGHT);
    const x = tileX(px),
      y = tileY(py),
      i = at(x, y),
      a = access(cells[i]!);
    if (
      (high && !a) ||
      (low && a) ||
      [-4, 0, 4].some((dx) => [-3, 0, 3].some((dy) => wallAt(px + dx, py + dy)))
    )
      return;
    occupied.add(i);
    return {
      x,
      y,
      pixelX: px,
      pixelY: py,
      kind: "core",
      objectiveIndex,
      sprite: PICKUP_SPRITES[index % PICKUP_SPRITES.length]!.id,
      hp: 1,
      solid: false,
      objectFlags: 0,
    };
  }
  function destroy({
    high,
    low,
    index,
    objectiveIndex,
  }: ObjectiveSite): PlacedItem | undefined {
    const { x, y } = map.guess(),
      flags = cells[at(x, y)]! >> 8;
    if ((high && !flags) || (low && flags)) return;
    const prop = propAt(x, y, index % PROP_DEFS.length);
    if (!prop) return;
    return {
      x,
      y,
      pixelX: prop.pixelX,
      pixelY: prop.pixelY,
      kind: "reactor",
      objectiveIndex,
      sprite: PROP_DEFS[prop.objectIndex]!.sprite.id,
      hp: prop.hp,
      solid: prop.impassable,
      objectFlags: prop.objectFlags,
    };
  }
  return { collect, destroy };
}

function distributeObjectives(
  map: Geometry,
  objectives: Mission["objectives"],
  grid: PlacementGrid,
  rng: DosRandom,
) {
  const items: PlacedItem[] = [];
  const place = objectivePlacer(map, grid, rng);
  for (const [objectiveIndex, o] of objectives.entries()) {
    if (o.kind !== "collect" && o.kind !== "destroy") continue;
    const high = !!(o.flags & 4) && map.accessCount > 1,
      low = !!(o.flags & 16);
    let placed = 0;
    for (let j = 0; j < o.count; j++) {
      for (let tries = 0; tries < (high || low ? 1000 : 100); tries++) {
        const item = place[o.kind]({
          high,
          low,
          index: o.index,
          objectiveIndex,
        });
        if (!item) continue;
        items.push(item);
        placed++;
        break;
      }
    }
    o.count = placed;
    o.required = Math.min(o.required, placed);
  }
  return items;
}

function keySite(
  map: Geometry,
  level: number,
  { available, occupied }: PlacementGrid,
) {
  const { cells } = map;
  const eligible = (x: number, y: number) => {
    const i = at(x, y);
    return (
      y < SIZE - 1 &&
      available(i) &&
      available(i + SIZE) &&
      tile(cells[i]!) === ROOM &&
      access(cells[i]!) === level - 1
    );
  };
  // DOS retries forever here. Use the same random draws, then a bounded deterministic scan.
  let p: Point | undefined;
  for (let n = 0; n < 16384; n++) {
    const v = map.guess();
    if (eligible(v.x, v.y)) {
      p = v;
      break;
    }
  }
  if (!p) {
    for (let i = 0; i < cells.length; i++)
      if (eligible(i % SIZE, Math.floor(i / SIZE))) {
        p = { x: i % SIZE, y: Math.floor(i / SIZE) };
        break;
      }
  }
  if (!p) {
    // Extremely crowded room: allow an occupied approach, preserving the ordered key chain.
    const i = cells.findIndex(
      (cell, index) =>
        tile(cell) === ROOM &&
        access(cell) === level - 1 &&
        !occupied.has(index),
    );
    if (i >= 0) p = { x: i % SIZE, y: Math.floor(i / SIZE) };
  }

  return p;
}

function distributeKeys(map: Geometry, grid: PlacementGrid) {
  const keys: (Point & { color: Color })[] = [];
  for (let level = map.accessCount - 1; level >= 1; level--) {
    const p = keySite(map, level, grid);
    if (p) {
      keys.push({ ...p, color: COLORS[level - 1]! });
      grid.occupied.add(at(p.x, p.y));
    } else
      for (const door of map.doors)
        if (door.key === COLORS[level - 1]) door.key = null;
  }

  return keys;
}

/** SetupMap's object sampling, objective placement and reverse-order key distribution. */
export function placeObjects(map: Geometry, mission: Mission, rng: DosRandom) {
  const props: PlacedProp[] = [];
  const objectives = mission.objectives.map((o) => ({ ...o }));
  const grid = placementGrid(map);
  for (const item of mission.items) {
    const count = Math.floor((item.density * map.width * map.height) / 1000);
    for (let n = 0; n < count; n++) {
      const point = map.guess(),
        prop = grid.propAt(point.x, point.y, item.index);
      if (prop) props.push(prop);
    }
  }

  const items = distributeObjectives(map, objectives, grid, rng);
  const keys = distributeKeys(map, grid);
  return { props, items, keys, objectives };
}
export function rows<T>(
  values: ArrayLike<T>,
  glyph: (v: T, i: number) => string,
): string[] {
  return Array.from({ length: SIZE }, (_, y) =>
    Array.from({ length: SIZE }, (_, x) => {
      const i = at(x, y);
      return glyph(values[i]!, i);
    }).join(""),
  );
}
export function terrain(map: Geometry) {
  const { left, right, top, bottom } = map.exit;
  return rows(map.cells, (cell, i) => {
    const x = i % SIZE,
      y = Math.floor(i / SIZE);
    if (tile(cell) === DOOR) return "D";
    if (map.blocked(i)) return "#";
    return x >= left && x < right && y >= top && y < bottom ? "E" : ".";
  });
}
