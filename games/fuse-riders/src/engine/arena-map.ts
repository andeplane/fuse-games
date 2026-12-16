/**
 * Arena maps: the ground a round is played on and the solid obstacles standing on it.
 *
 * An obstacle is simulation geometry, not decoration. A rider that touches one dies exactly as it dies against the
 * boundary, and a bomb blast clears it away, so the layout has to be identical on every device: it is generated once
 * per round from the game's own seeded stream and travels in snapshots and checkpoints like any other state.
 *
 * The visual STYLE a device renders in (`ThemeId`) is a separate, per-device choice and is deliberately not part of
 * this: a map says where the rocks are and what colour the ground is, a style says how walls, trails and sprites draw.
 */

import type { ObstacleMotion } from "./scenery-motion.js";
import type { Bounds, Segment } from "./geometry.js";
import { obstacleBlocksPath } from "./obstacle-geometry.js";

export {
  type ObstacleSegment,
  type ObstacleHitbox,
  OBSTACLE_HIT_SHAPES,
  hitboxBlocksPath,
  hitboxBounceNormal,
  obstacleHitbox,
  obstacleEdges,
  obstacleBlocksPath,
  obstacleBounceNormal,
  obstacleDistanceSquared,
  obstacleTouchesCircle,
  segmentObstacleDistanceSquared,
} from "./obstacle-geometry.js";

export const ARENA_MAPS = [
  "classic",
  "desert",
  "forest",
  "city",
  "wrap",
  "cross",
  "drift",
  "trains",
] as const;
export type ArenaMapId = (typeof ARENA_MAPS)[number];
/**
 * `rotate` cycles `ROTATION_MAPS`: the obstacle maps and `classic`, the obstacle-free arena, so a match has open
 * rounds among the cluttered ones. Naming `classic` is how a room turns obstacles off altogether.
 *
 * Two maps change the board's edges rather than what stands on it. `wrap` has none until overtime: riders, shells,
 * bullets, thrown bombs and blasts all carry through one side and out of the other (see `wrap.ts`). `cross` is the
 * classic arena under exactly the classic rules, and differs only in how it is drawn — shifted by half a board, so
 * the outer wall meets in a cross at the middle of the screen and the screen's own edges are open. Neither is in the
 * rotation: one changes the rules of the edges and the other only how hard the board is to read, so a room opts in.
 *
 * Two more put scenery that moves on the board (`scenery-motion.ts`). `drift` is the wrapping board with a cross of
 * walls on it that wanders like a screensaver logo, turned back by the board's edges. `trains` keeps the classic
 * walls and lays a new railway every round (`railway.ts`); the track is decoration, the trains kill. Both are
 * opt-in too.
 */
export type ArenaMapChoice = ArenaMapId | "rotate";
export const ARENA_MAP_CHOICES = ["rotate", ...ARENA_MAPS] as const;
export const ROTATION_MAPS = [
  "classic",
  "desert",
  "forest",
  "city",
] as const satisfies readonly ArenaMapId[];

export const OBSTACLE_KINDS = [
  "rock",
  "building",
  "crate",
  "pyramid",
  "wall",
  "train",
] as const;
export type ObstacleKind = (typeof OBSTACLE_KINDS)[number];
/** Kinds a blast does not clear and the overtime walls do not crush: the moving pieces a map is made of. */
export const PERMANENT_OBSTACLE_KINDS: readonly ObstacleKind[] = Object.freeze([
  "wall",
  "train",
]);
export function obstacleIsPermanent(obstacle: Pick<Obstacle, "kind">): boolean {
  return PERMANENT_OBSTACLE_KINDS.includes(obstacle.kind);
}

/**
 * The kinds a layout samples from the shared prop catalog. The movers are shaped by the map that lays them
 * (`scenery-motion.ts`) rather than by any artwork, so they have no catalog entry.
 */
export type PropObstacleKind = Exclude<ObstacleKind, "wall" | "train">;
export function isPropObstacleKind(
  kind: ObstacleKind,
): kind is PropObstacleKind {
  return !PERMANENT_OBSTACLE_KINDS.includes(kind);
}

export interface ObstacleVariant {
  readonly id: string;
  readonly width: number;
  readonly height: number;
}
/** Fixed collider sizes from the source art. List order and dimensions are simulation rules. */
export const OBSTACLE_VARIANTS: Record<
  PropObstacleKind,
  readonly ObstacleVariant[]
> = {
  rock: [
    { id: "rock-small-faceted", width: 56.0, height: 56.0 },
    { id: "rock-large-cracked", width: 100.0, height: 100.0 },
    { id: "rock-medium-fused", width: 76.0, height: 76.0 },
  ],
  building: [
    { id: "building-small-sandstone", width: 96.0, height: 64.71111111111111 },
    { id: "building-small-vent", width: 60.55066921606119, height: 104.0 },
    { id: "building-small-workshop", width: 112.0, height: 49.55591572123177 },
    { id: "building-large-warehouse", width: 208.0, height: 69.06459948320413 },
    { id: "building-large-factory", width: 104.69938650306747, height: 184.0 },
    {
      id: "building-large-sandstone",
      width: 160.0,
      height: 135.23421588594704,
    },
  ],
  crate: [
    { id: "crate-small-wood", width: 36.0, height: 34.76527331189711 },
    {
      id: "crate-long-wood",
      width: 80.00000000000001,
      height: 34.87544483985766,
    },
    { id: "crate-tall-metal", width: 42.134529147982065, height: 72.0 },
    { id: "crate-wide-amber", width: 60.0, height: 35.22673031026253 },
  ],
  pyramid: [
    { id: "pyramid-small-sandstone", width: 72.0, height: 70.25806451612904 },
    { id: "pyramid-large-stepped", width: 144.0, height: 84.23492560689115 },
    { id: "pyramid-tall-obsidian", width: 77.52089704383282, height: 112.0 },
  ],
};
/**
 * IDs survive removals and rollback; neither array position nor the map's skin selects geometry. A mover carries no
 * artwork of its own, so it has no variant.
 */
export function obstacleVariant(
  obstacle: Pick<Obstacle, "id" | "kind">,
): ObstacleVariant | null {
  if (!isPropObstacleKind(obstacle.kind)) return null;
  const variants = OBSTACLE_VARIANTS[obstacle.kind];
  return variants[(obstacle.id - 1) % variants.length]!;
}

/**
 * A prop stands at exactly its catalog collider, so a checkpoint cannot smuggle in a rock of any other size. A mover's
 * size is its map's; the checkpoint's own map checks decide whether it belongs on this board at all.
 */
export function validObstacleDimensions(obstacle: Obstacle): boolean {
  const variant = obstacleVariant(obstacle);
  if (!variant) return obstacle.halfWidth > 0 && obstacle.halfHeight > 0;
  return (
    obstacle.halfWidth === variant.width / 2 &&
    obstacle.halfHeight === variant.height / 2
  );
}

/** Axis-aligned and centred, so every test below is a clamp rather than a rotation. */
export interface Obstacle {
  id: number;
  kind: ObstacleKind;
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  /** Present on scenery that moves: advanced once a tick by `moveScenery`, and restored from a checkpoint with it. */
  motion?: ObstacleMotion;
}

/** Bounds the whole obstacle rectangle must sit inside, already inset by the boundary. */
export type ObstacleBounds = Bounds;
/** A capsule no obstacle may touch: the spawn point and the road ahead of it. */
export interface ClearCapsule extends Segment {
  radius: number;
}
/** A whole board's worth. Also the checkpoint's array bound, so a hostile layout cannot grow the state. */
export const MAX_OBSTACLES = 40;
/** Obstacles keep clear of the boundary wall, so a rider can always ride the perimeter. */
export const OBSTACLE_WALL_MARGIN = 26;
export const OBSTACLE_PLACEMENT_ATTEMPTS = 24;

interface ObstacleSpecies {
  /** Only catalog props are sampled; a map's movers are laid by `scenery-motion.ts`, not by a recipe. */
  kind: PropObstacleKind;
  /** Inclusive count range; the roll is one RNG sample whatever the outcome. */
  min: number;
  max: number;
}
interface ArenaMapRecipe {
  species: readonly ObstacleSpecies[];
  /** Gap every pair of obstacles keeps, so the board is never sealed into rooms a rider cannot leave. */
  spacing: number;
}

/**
 * Sizes are in world units against a 1600x900 arena with a rider 14 units across and a turning circle near 54, so
 * the smallest gap a layout can leave (`spacing`) is comfortably wider than the tightest turn a rider can make.
 */
export const ARENA_MAP_RECIPES: Record<ArenaMapId, ArenaMapRecipe> = {
  classic: { species: [], spacing: 0 },
  desert: {
    spacing: 76,
    species: [
      { kind: "pyramid", min: 3, max: 4 },
      { kind: "rock", min: 4, max: 6 },
      { kind: "building", min: 2, max: 3 },
      { kind: "crate", min: 3, max: 4 },
    ],
  },
  forest: {
    spacing: 70,
    species: [
      { kind: "rock", min: 4, max: 6 },
      { kind: "building", min: 3, max: 4 },
      { kind: "crate", min: 3, max: 5 },
      { kind: "pyramid", min: 2, max: 3 },
    ],
  },
  city: {
    spacing: 104,
    species: [
      { kind: "building", min: 4, max: 6 },
      { kind: "crate", min: 4, max: 6 },
      { kind: "pyramid", min: 2, max: 3 },
      { kind: "rock", min: 2, max: 3 },
    ],
  },
  wrap: { species: [], spacing: 0 },
  cross: { species: [], spacing: 0 },
  drift: { species: [], spacing: 0 },
  trains: { species: [], spacing: 0 },
};

/** Whether a map's edges are open until overtime: `wrap`, and `drift`, which is `wrap` with a wandering cross on it. */
export function mapWraps(map: ArenaMapId): boolean {
  return map === "wrap" || map === "drift";
}

/** Whether there is anything solid on the board besides the wall: sampled scenery, or the movers a map starts with. */
export function mapHasScenery(map: ArenaMapId): boolean {
  return (
    ARENA_MAP_RECIPES[map].species.length > 0 ||
    map === "drift" ||
    map === "trains"
  );
}

/** The inset a round starts with. A wrapping board has no wall to inset until overtime brings one in from the edges. */
export function initialBoundaryInset(map: ArenaMapId, walled: number): number {
  return mapWraps(map) ? 0 : walled;
}

/**
 * Whether the board's edges are open right now. Overtime closes them: the walls come in from the very edge, and from
 * the first tick they stand the round is an ordinary walled one, which is how a wrapping round is guaranteed to end.
 */
export function edgesOpen(board: {
  map: ArenaMapId;
  boundaryInset: number;
}): boolean {
  return mapWraps(board.map) && board.boundaryInset <= 0;
}

export interface ObstacleLayoutOptions {
  map: ArenaMapId;
  bounds: ObstacleBounds;
  /** The game's seeded stream; the number of samples drawn depends only on the values it returns. */
  random: () => number;
  keepClear: readonly ClearCapsule[];
}

/**
 * The round's layout. Rejection sampling with a bounded attempt count per obstacle: a crowded board simply places
 * fewer, which every replica agrees on because the rejections are driven by the same samples in the same order.
 */
export function generateObstacles(options: ObstacleLayoutOptions): Obstacle[] {
  const recipe = ARENA_MAP_RECIPES[options.map];
  const { random } = options;
  const placed: Obstacle[] = [];
  for (const species of recipe.species) {
    const count =
      species.min + Math.floor(random() * (species.max - species.min + 1));
    for (
      let index = 0;
      index < count && placed.length < MAX_OBSTACLES;
      index += 1
    ) {
      const candidate = placeObstacle(options, species, placed);
      if (candidate) placed.push(candidate);
    }
  }
  return placed;
}

function placeObstacle(
  { map, bounds, random, keepClear }: ObstacleLayoutOptions,
  species: ObstacleSpecies,
  placed: readonly Obstacle[],
): Obstacle | undefined {
  const recipe = ARENA_MAP_RECIPES[map];
  for (let attempt = 0; attempt < OBSTACLE_PLACEMENT_ATTEMPTS; attempt += 1) {
    const variant = obstacleVariant({
      kind: species.kind,
      id: placed.length + 1,
    })!;
    const halfWidth = variant.width / 2;
    const halfHeight = variant.height / 2;
    const spanX = bounds.maxX - bounds.minX - 2 * halfWidth;
    const spanY = bounds.maxY - bounds.minY - 2 * halfHeight;
    // Two samples are drawn either way, so a board too small for this species does not shift every later roll.
    const x = bounds.minX + halfWidth + random() * Math.max(0, spanX);
    const y = bounds.minY + halfHeight + random() * Math.max(0, spanY);
    if (spanX < 0 || spanY < 0) break;
    const candidate: Obstacle = {
      id: placed.length + 1,
      kind: species.kind,
      x,
      y,
      halfWidth,
      halfHeight,
    };
    if (
      keepClear.some((capsule) =>
        obstacleBlocksPath(candidate, capsule, capsule.radius),
      )
    )
      continue;
    if (placed.some((other) => obstacleGap(candidate, other) < recipe.spacing))
      continue;
    return candidate;
  }

  return undefined;
}

/** Rotation is by round rather than by roll, so a match visits every map in the rotation before it repeats one. */
export function chooseArenaMap(
  choice: ArenaMapChoice,
  seed: number,
  round: number,
): ArenaMapId {
  if (choice !== "rotate") return choice;
  const offset = (seed >>> 0) % ROTATION_MAPS.length;
  // `round` starts at 1 and only ever grows within a match.
  return ROTATION_MAPS[
    (offset + Math.max(0, round - 1)) % ROTATION_MAPS.length
  ]!;
}

/** Retained only while the whole rectangle is still in play: overtime walls crush what they reach. */
export function obstacleInsideBounds(
  obstacle: Obstacle,
  bounds: ObstacleBounds,
): boolean {
  return (
    obstacle.x - obstacle.halfWidth >= bounds.minX &&
    obstacle.x + obstacle.halfWidth <= bounds.maxX &&
    obstacle.y - obstacle.halfHeight >= bounds.minY &&
    obstacle.y + obstacle.halfHeight <= bounds.maxY
  );
}

/** Conservative bounding-box separation, also used for circular rocks during placement. */
function obstacleGap(a: Obstacle, b: Obstacle): number {
  const dx = Math.max(Math.abs(a.x - b.x) - a.halfWidth - b.halfWidth, 0);
  const dy = Math.max(Math.abs(a.y - b.y) - a.halfHeight - b.halfHeight, 0);
  return Math.sqrt(dx * dx + dy * dy);
}
