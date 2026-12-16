import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  MAX_ARENA_WIDTH,
  MAX_ARENA_HEIGHT,
  MIN_PLAYERS,
  arenaSize,
  isArenaSize,
  GRAVITY_FIELD_TICKS,
  GRAVITY_MAX_RADIUS,
  GRAVITY_MIN_RADIUS,
  PICKUP_TYPES,
  type GameState,
  type BombState,
  type BlastState,
  type PickupState,
  type TracerState,
} from "../game.js";
import { PORTAL_LIFETIME_TICKS, PORTAL_WARMUP_TICKS } from "../portal.js";
import {
  OBSTACLE_KINDS,
  validObstacleDimensions,
  type Obstacle,
} from "../arena-map.js";
import {
  MAX_MOVER_SPEED,
  TRAIN_CAR_HALF_SIZE,
  trackLength,
  type Track,
} from "../scenery-motion.js";
import { MAX_TRACK_POINTS, MAX_TRACKS, MAX_TRAINS } from "../railway.js";
import {
  type Guard,
  record,
  number,
  integer,
  range,
  count,
  text,
  optional,
  array,
  shape,
  position,
} from "./guards.js";

export const portalPair: Guard = shape({
  id: text,
  gates: (v) =>
    Array.isArray(v) &&
    v.length === 2 &&
    v.every(shape({ x: position, y: position, halfLength: range(0.001, 150) })),
  expiresAtTick: integer,
});
const blastRadius = range(0, 1000);
const velocity = range(-1000, 1000);
const bombFields = {
  id: integer,
  ownerId: text,
  launchX: position,
  launchY: position,
  x: position,
  y: position,
  launchedTick: integer,
  landsAtTick: integer,
  explodeAtTick: integer,
  blastRange: blastRadius,
  flightPath: array(shape({ x: position, y: position, angle: number }), 32),
  shot: optional((v) => integer(v) && v !== 0),
  portalCooldownUntilTick: optional(integer),
  shell: optional(
    shape({
      vx: velocity,
      vy: velocity,
      bounces: optional((v) => count(1_000_000)(v) && v !== 0),
    }),
  ),
} satisfies Record<keyof BombState, Guard>;
export const bomb = shape(bombFields);
/** A bullet's direction is a unit vector; the bullet itself was resolved the tick it was fired. */
export const tracer = shape({
  id: integer,
  ownerId: text,
  launchX: position,
  launchY: position,
  x: position,
  y: position,
  vx: range(-1, 1),
  vy: range(-1, 1),
  launchedTick: integer,
  expiresAtTick: integer,
  shot: optional((v) => integer(v) && v !== 0),
} satisfies Record<keyof TracerState, Guard>);
export const blast = shape({
  bombId: integer,
  ownerId: text,
  circle: shape({ x: position, y: position, radius: blastRadius }),
  expiresAtTick: integer,
} satisfies Record<keyof BlastState, Guard>);
export const pickup = shape({
  id: integer,
  type: (v) =>
    typeof v === "string" && (PICKUP_TYPES as readonly string[]).includes(v),
  x: position,
  y: position,
} satisfies Record<keyof PickupState, Guard>);
const moverSpeed = range(-MAX_MOVER_SPEED, MAX_MOVER_SPEED);
const bounceMotion: Guard = shape({
  kind: (v) => v === "bounce",
  vx: moverSpeed,
  vy: moverSpeed,
});
const railMotion: Guard = shape({
  kind: (v) => v === "rail",
  // Loose here; the walk over the decoded state below holds both to the round's own railway.
  track: count(MAX_TRACKS - 1),
  along: range(0, MAX_ARENA_WIDTH * 4),
  speed: moverSpeed,
  train: count(MAX_TRAINS - 1),
});
const motion: Guard = (v) => bounceMotion(v) || railMotion(v);
/**
 * Every rail point keeps a car centred on it wholly on the board, so no admitted track can carry a car off it. Bounded
 * here by the biggest arena; the walk over the decoded state holds it to the round's own.
 */
const railPoint: Guard = shape({
  x: range(TRAIN_CAR_HALF_SIZE, MAX_ARENA_WIDTH - TRAIN_CAR_HALF_SIZE),
  y: range(TRAIN_CAR_HALF_SIZE, MAX_ARENA_HEIGHT - TRAIN_CAR_HALF_SIZE),
});
export const track: Guard = shape({
  points: (v) =>
    array(railPoint, MAX_TRACK_POINTS)(v) && (v as unknown[]).length >= 3,
} satisfies Record<keyof Track, Guard>);
const obstacleShape: Guard = shape({
  id: (v) => integer(v) && v !== 0,
  kind: (v) =>
    typeof v === "string" && (OBSTACLE_KINDS as readonly string[]).includes(v),
  x: position,
  y: position,
  halfWidth: range(1, MAX_ARENA_WIDTH / 2),
  halfHeight: range(1, MAX_ARENA_HEIGHT / 2),
  motion: optional(motion),
} satisfies Record<keyof Obstacle, Guard>);
/**
 * A wall of the drifting cross spans the board. Anything else is bounded well under it: scenery is something a
 * rider rides around, not a second wall.
 */
export const obstacle: Guard = (v) =>
  obstacleShape(v) &&
  record(v) &&
  (v.kind === "wall" ||
    ((v.halfWidth as number) <= ARENA_WIDTH / 4 &&
      (v.halfHeight as number) <= ARENA_HEIGHT / 4));
export const gravityField: Guard = shape({
  x: position,
  y: position,
  radius: range(GRAVITY_MIN_RADIUS, GRAVITY_MAX_RADIUS),
  expiresAtTick: integer,
});
function validBombs(game: GameState): boolean {
  for (const [id, b] of game.bombs) {
    if (
      id !== b.id ||
      id >= game.nextBombId ||
      !game.matchStats.has(b.ownerId) ||
      b.launchedTick > game.tick ||
      b.landsAtTick < b.launchedTick ||
      b.explodeAtTick < b.launchedTick
    )
      return false;
    if (!b.shell && b.flightPath.length === 0) return false;
    // A pull's shot id is its first bomb's id, so no bomb names a shot issued after it.
    if (b.shot !== undefined && b.shot > id) return false;
  }
  return true;
}
function validTracers(game: GameState): boolean {
  // Tracers are held in id order (the order they were fired in), which also makes their ids distinct.
  let previousTracer = 0;
  for (const t of game.tracers) {
    if (
      game.bombs.has(t.id) ||
      t.id <= previousTracer ||
      t.id >= game.nextBombId ||
      !game.matchStats.has(t.ownerId) ||
      t.launchedTick > game.tick ||
      t.expiresAtTick < t.launchedTick ||
      (t.shot !== undefined && t.shot > t.id)
    )
      return false;
    previousTracer = t.id;
  }
  for (const b of game.blasts)
    if (b.bombId >= game.nextBombId || !game.matchStats.has(b.ownerId))
      return false;
  return true;
}
function validPickupsAndPortals(game: GameState): boolean {
  const pickupIds = new Set<number>();
  for (const p of game.pickups) {
    if (pickupIds.has(p.id) || p.id >= game.nextPickupId) return false;
    pickupIds.add(p.id);
  }
  // Transit exit safety exempts the pair in use by id, so duplicate ids would exempt a foreign wall.
  const portalIds = new Set<string>();
  for (const pair of game.portalPairs) {
    if (
      portalIds.has(pair.id) ||
      pair.expiresAtTick <= game.tick ||
      pair.expiresAtTick - game.tick >
        PORTAL_LIFETIME_TICKS + PORTAL_WARMUP_TICKS
    )
      return false;
    portalIds.add(pair.id);
  }
  return true;
}
function validBoard(game: GameState): boolean {
  // A railway belongs to the trains map, and every loop of it is long enough to run along.
  if (game.tracks.length > 0 && game.map !== "trains") return false;
  if (game.tracks.some((loop) => !(trackLength(loop) > 0))) return false;
  // The board is one a round can be played on, its walls have not met, and every rail stays on it.
  if (!isArenaSize(game.width, game.height)) return false;
  // And the one this round's riders are played on: `prepareRound` sizes it from them, and a room with no round yet
  // (the lobby, whose participants are empty) is on the standard board.
  const board = arenaSize(
    game.roundParticipants.size >= MIN_PLAYERS
      ? game.roundParticipants.size
      : 0,
  );
  if (game.width !== board.width || game.height !== board.height) return false;
  if (game.boundaryInset >= game.height / 2) return false;
  if (
    game.tracks.some((loop) =>
      loop.points.some(
        (point) =>
          point.x > game.width - TRAIN_CAR_HALF_SIZE ||
          point.y > game.height - TRAIN_CAR_HALF_SIZE,
      ),
    )
  )
    return false;
  return true;
}
function onCorrectMap(game: GameState, piece: Obstacle): boolean {
  // Only the kinds that move carry a motion, and each mover belongs to the map that lays it: a rock on the
  // classic board never moves, and a blast-proof wall never stands anywhere but on the drifting cross.
  if (piece.motion && piece.kind !== "wall" && piece.kind !== "train")
    return false;
  if (piece.kind === "wall" && game.map !== "drift") return false;
  if (piece.kind === "train" && game.map !== "trains") return false;
  return true;
}
function validMotion(game: GameState, piece: Obstacle): boolean {
  if (!onCorrectMap(game, piece)) return false;
  // A car is somewhere on a loop of the round's railway.
  if (
    piece.motion?.kind === "rail" &&
    (piece.kind !== "train" ||
      piece.motion.track >= game.tracks.length ||
      piece.motion.along > trackLength(game.tracks[piece.motion.track]!))
  )
    return false;
  // A bouncing piece's step fits inside the room it has to bounce in, so it cannot overshoot the far edge.
  if (
    piece.motion?.kind === "bounce" &&
    (piece.kind !== "wall" ||
      Math.abs(piece.motion.vx) > game.width - 2 * piece.halfWidth ||
      Math.abs(piece.motion.vy) > game.height - 2 * piece.halfHeight)
  )
    return false;
  return true;
}
function validObstacles(game: GameState): boolean {
  // IDs select fixed catalog variants and identify destroyed pieces for the renderer.
  // Validate their dimensions and keep every obstacle inside the arena.
  const obstacleIds = new Set<number>();
  for (const piece of game.obstacles) {
    if (obstacleIds.has(piece.id) || !validObstacleDimensions(piece))
      return false;
    obstacleIds.add(piece.id);
    if (
      piece.x - piece.halfWidth < 0 ||
      piece.x + piece.halfWidth > game.width ||
      piece.y - piece.halfHeight < 0 ||
      piece.y + piece.halfHeight > game.height
    )
      return false;
    if (!validMotion(game, piece)) return false;
  }
  for (const field of game.gravityFields)
    if (
      field.expiresAtTick <= game.tick ||
      field.expiresAtTick > game.tick + GRAVITY_FIELD_TICKS
    )
      return false;
  return true;
}
export function validField(game: GameState): boolean {
  return (
    validBombs(game) &&
    validTracers(game) &&
    validPickupsAndPortals(game) &&
    validBoard(game) &&
    validObstacles(game)
  );
}
