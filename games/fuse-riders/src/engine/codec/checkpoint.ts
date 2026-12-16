import { MAX_PLAYERS } from "../tuning.js";
import { MAX_BOARD_PICKUPS } from "../power-progression.js";
import {
  ARENA_WIDTH,
  ARENA_HEIGHT,
  MAX_ARENA_WIDTH,
  MAX_ARENA_HEIGHT,
  MAX_GRAVITY_FIELDS,
  type GameState,
} from "../game.js";
import { MAX_PORTAL_PAIRS } from "../portal.js";
import { ARENA_MAPS, MAX_OBSTACLES } from "../arena-map.js";
import { parseRoomSettings } from "../room-settings.js";
import { MAX_TRACKS } from "../railway.js";
import { MAX_ROUND_SHOTS } from "../shot-log.js";
import { MAX_MOMENTS } from "../moments.js";
import {
  type Guard,
  record,
  integer,
  range,
  count,
  text,
  name,
  boolean,
  optional,
  array,
  shape,
  map,
} from "./guards.js";
import { MAX_CHECKPOINT_TRAILS, player, validRiders } from "./rider-state.js";
import {
  stats,
  moment,
  shotRecord,
  validShots,
  validDecidedRound,
  validMoments,
  validStandings,
} from "./round-records.js";
import {
  portalPair,
  bomb,
  tracer,
  blast,
  pickup,
  track,
  obstacle,
  gravityField,
  validField,
} from "./field-state.js";

/** Eight riders at the trail cap encode to about 3 MB (six did to about 2.2 MB); `MAX_SNAPSHOT_BYTES` in `fuse-netcode` carries this text. */
export const MAX_CHECKPOINT_BYTES = 3_400_000;
export { MAX_CHECKPOINT_TRAILS } from "./rider-state.js";
// A fully detached segment visits ten nodes. Reserve additional nodes for the rest of the world.
const MAX_CHECKPOINT_NODES = MAX_PLAYERS * MAX_CHECKPOINT_TRAILS * 10 + 30_000;
const MAX_HISTORY = 128;
const MAX_ACTIVE_OBJECTS = 256;
const MAX_MAP_ENTRIES = 256;
const MAX_TREE_DEPTH = 16;
/**
 * Required, and whole. Every game a peer on these rules can hold was created with settings and only ever replaced them
 * with a parsed or spread copy, so a state without them, or with a field missing, is not one of ours. The parser alone
 * is too kind for this boundary: it fills in flags a browser saved before they existed, and the simulation reads the
 * object that arrived, not the parser's copy.
 */
const settings: Guard = (v) => {
  const parsed = parseRoomSettings(v);
  return (
    parsed !== undefined &&
    record(v) &&
    Object.keys(v).length === Object.keys(parsed).length &&
    Object.keys(parsed).every((key) => v[key] !== undefined)
  );
};
const gameShape = shape({
  settings,
  matchId: text,
  round: (v) => integer(v) && (v as number) > 0,
  tick: integer,
  phase: (v) =>
    typeof v === "string" &&
    ["lobby", "countdown", "playing", "roundOver", "matchOver"].includes(v),
  phaseEndsAtTick: optional(integer),
  roundStartedTick: optional(integer),
  // One of the arenas a round is played on (`arenaSize`); the pair is checked together in `gameInvariants`.
  width: range(ARENA_WIDTH, MAX_ARENA_WIDTH),
  height: range(ARENA_HEIGHT, MAX_ARENA_HEIGHT),
  boundaryInset: range(0, MAX_ARENA_HEIGHT / 2 - 1),
  map: (v) =>
    typeof v === "string" && (ARENA_MAPS as readonly string[]).includes(v),
  obstacles: array(obstacle, MAX_OBSTACLES),
  tracks: array(track, MAX_TRACKS),
  players: map(text, player, MAX_PLAYERS),
  bombs: map(integer, bomb, MAX_ACTIVE_OBJECTS),
  tracers: array(tracer, MAX_ACTIVE_OBJECTS),
  blasts: array(blast, MAX_ACTIVE_OBJECTS),
  pickups: array(pickup, MAX_BOARD_PICKUPS),
  portalPairs: array(portalPair, MAX_PORTAL_PAIRS),
  gravityFields: array(gravityField, MAX_GRAVITY_FIELDS),
  nextTrailPieceId: (v) => integer(v) && v !== 0,
  nextBombId: integer,
  nextPickupId: integer,
  nextPickupSpawnTick: integer,
  seed: count(0xffffffff),
  randomState: count(0xffffffff),
  leaderboard: map(
    text,
    shape({
      id: text,
      name,
      totalScoreUnits: integer,
      roundsPlayed: integer,
      roundWins: integer,
      matchWins: integer,
    }),
    MAX_HISTORY,
  ),
  roundParticipants: map(
    text,
    shape({ id: text, name, eliminatedAtTick: optional(integer) }),
    MAX_PLAYERS,
  ),
  roundPlacements: array(
    shape({
      playerId: text,
      name,
      place: (v) => count(MAX_PLAYERS)(v) && v !== 0,
      scoreUnits: integer,
    }),
    MAX_PLAYERS,
  ),
  roundScored: boolean,
  matchFinishers: array(text, MAX_PLAYERS),
  matchStats: map(text, stats, MAX_HISTORY),
  moments: array(moment, MAX_MOMENTS),
  shots: array(shotRecord, MAX_ROUND_SHOTS),
  decidedRound: optional(
    shape({
      matchId: text,
      round: (v) => integer(v) && v !== 0,
      tick: integer,
      shots: array(shotRecord, MAX_ROUND_SHOTS),
      rating: optional(
        shape({
          durationTicks: optional(integer),
          finishers: array(text, MAX_PLAYERS),
          standings: array(
            shape({
              playerId: text,
              name,
              slot: count(MAX_PLAYERS - 1),
              color: text,
              place: (v) => count(MAX_PLAYERS)(v) && v !== 0,
              scoreUnits: integer,
            }),
            MAX_PLAYERS,
          ),
        }),
      ),
    }),
  ),
  roundWinnerId: optional(text),
  matchWinnerId: optional(text),
} satisfies Record<keyof GameState, Guard>);

function decodeMap(
  value: Record<string, unknown>,
  depth: number,
  budget: { nodes: number },
): Map<unknown, unknown> {
  if (
    Object.keys(value).length !== 1 ||
    !Array.isArray(value.$map) ||
    value.$map.length > MAX_MAP_ENTRIES
  )
    throw new Error("Invalid map");
  const result = new Map<unknown, unknown>();
  for (const entry of value.$map) {
    if (
      !Array.isArray(entry) ||
      entry.length !== 2 ||
      !(typeof entry[0] === "string" || typeof entry[0] === "number") ||
      result.has(entry[0])
    )
      throw new Error("Invalid map entry");
    result.set(entry[0], decodeTree(entry[1], depth + 1, budget));
  }
  return result;
}
/** A bounded traversal precedes map construction and catches deep/large hostile storage. */
function decodeTree(value: unknown, depth = 0, budget = { nodes: 0 }): unknown {
  if (++budget.nodes > MAX_CHECKPOINT_NODES || depth > MAX_TREE_DEPTH)
    throw new Error("Checkpoint complexity limit");
  if (Array.isArray(value)) {
    if (value.length > MAX_CHECKPOINT_TRAILS)
      throw new Error("Checkpoint array limit");
    return value.map((item) => decodeTree(item, depth + 1, budget));
  }
  if (!record(value)) return value;
  if (Object.keys(value).length === 1 && value.$number === "-0") return -0;
  if (Object.hasOwn(value, "$map")) return decodeMap(value, depth, budget);
  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (["__proto__", "constructor", "prototype"].includes(key))
      throw new Error("Invalid object key");
    result[key] = decodeTree(item, depth + 1, budget);
  }
  return result;
}

function gameInvariants(game: GameState): boolean {
  return (
    validRiders(game) &&
    validStandings(game) &&
    validField(game) &&
    validShots(game) &&
    validDecidedRound(game) &&
    validMoments(game)
  );
}
/** Replica state: connection flags and active gestures are preserved exactly, including negative zero. */
export function encodeGameState(game: GameState): string {
  return JSON.stringify(game, (_key, value: unknown) =>
    value instanceof Map
      ? { $map: [...value] }
      : Object.is(value, -0)
        ? { $number: "-0" }
        : value,
  );
}
export function decodeGameState(raw: unknown): GameState | undefined {
  if (typeof raw !== "string" || raw.length > MAX_CHECKPOINT_BYTES) return;
  try {
    const value: unknown = decodeTree(JSON.parse(raw));
    if (!gameShape(value)) return;
    const game = value as GameState;
    return gameInvariants(game) ? game : undefined;
  } catch {
    return;
  }
}
