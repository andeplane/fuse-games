import { validPlayerName as validName } from "fuse-platform/player-name";
import {
  orderedSeats,
  uint32,
  type SeatRecord,
  type Stage,
  createSeatListDecoder,
} from "fuse-netcode";
import {
  NO_WINNER,
  STEPS_PER_TICK,
  decodeWorld,
  encodeWorld,
  isInt,
} from "../engine/index.js";
import { mapById, mapChoice } from "./maps.js";
import { parseFrontDecision, isFrontBot } from "./result.js";
import {
  parseHistoryPlayer,
  parseHistoryReceipts,
} from "fuse-platform/history-api";
import type { Room } from "./game.js";
import {
  CAPACITY,
  COUNTDOWN_TICKS,
  MAX_WATCHERS,
  parseSettings,
  validMatchId,
  isAvatar,
  playerKey,
} from "./entries.js";

// ---- checkpoint and hash ----
const STAGES: readonly Stage[] = ["lobby", "running", "over"];
/** A seat as a tuple in a fixed order, so the encoding (and so the hash) never depends on key insertion order. */
// prettier-ignore
const seatTuple = (s: SeatRecord) =>
  [s.id, s.name, s.slot, s.avatarId, s.connected, s.bot, s.watcher === true, s.bot ? -1 : (s.generation ?? -1), s.away === true];

function validSeatPosition(watcher: unknown, slot: unknown, avatarId: unknown) {
  return watcher
    ? slot === -1 && avatarId === ""
    : isInt(slot, 0, CAPACITY - 1) && isAvatar(avatarId);
}

function seatFlags({
  bot,
  watcher,
  generation,
  away,
  connected,
}: {
  bot: unknown;
  watcher: unknown;
  generation: unknown;
  away: unknown;
  connected: unknown;
}) {
  if (bot ? generation !== -1 || watcher : !uint32(generation)) return;
  if (away && connected) return;
  return {
    connected: connected as boolean,
    bot: bot as boolean,
    ...(watcher ? { watcher: true as const } : {}),
    ...(bot ? {} : { generation: generation as number }),
    ...(away ? { away: true as const } : {}),
  };
}

function decodeSeat(raw: unknown): SeatRecord | undefined {
  if (!Array.isArray(raw) || raw.length !== 9) return;
  const [id, name, slot, avatarId, connected, bot, watcher, generation, away] =
    raw as unknown[];
  const flags = [connected, bot, watcher, away];
  if (
    !playerKey(id) ||
    !validName(name) ||
    flags.some((f) => typeof f !== "boolean")
  )
    return;
  if (!validSeatPosition(watcher, slot, avatarId)) return;
  const status = seatFlags({ bot, watcher, generation, away, connected });
  if (!status) return;
  return {
    id,
    name,
    slot: slot as number,
    avatarId: avatarId as string,
    ...status,
  };
}

const decodeSeats = createSeatListDecoder({
  capacity: CAPACITY,
  maxWatchers: MAX_WATCHERS,
  decodeSeat,
});
/** `[matchId, stage, settings, play]` before the netcode's streams and hash, then `[seats, startAt, world]`. */
export function encode(room: Room): unknown[] {
  return [
    room.matchId,
    room.stage,
    structuredClone(room.settings),
    structuredClone(room.play),
    orderedSeats(room.seats.values()).map(seatTuple),
    room.startAt,
    room.world && encodeWorld(room.world),
    room.decided && structuredClone(room.decided),
    structuredClone(room.history),
  ];
}

function validTimeline(room: Room, world: NonNullable<Room["world"]>) {
  const { startAt, tick, stage } = room;
  if (startAt < 1 || startAt > tick + COUNTDOWN_TICKS) return false;
  const folded = tick >= startAt ? tick - startAt + 1 : 0;
  if (world.step !== folded * STEPS_PER_TICK) return false;
  if ((stage === "over") !== (world.winner !== NO_WINNER)) return false;
  return true;
}

function readMatchWorld(rawWorld: unknown, play: Room["play"]) {
  if (play.map === null) return;
  const world = decodeWorld(rawWorld, mapById(play.map));
  if (!world || world.players.length % 2 !== 0) return;
  // The map must hold the match: a fort for every slot in play.
  if (world.players.length > 2 * mapChoice(play.map).teams) return;
  if (world.players.length < 2 * play.size) return;
  if (world.players.some((p, index) => p.seat !== index)) return;
  return world;
}

function restoreMatch(
  room: Room,
  rawWorld: unknown,
  rawDecided: unknown,
): Room | undefined {
  const { tick, play, startAt } = room;
  const world = readMatchWorld(rawWorld, play);
  if (!world) return;
  if (!validTimeline(room, world)) return;
  room.world = world;
  const decided = parseFrontDecision(rawDecided, world, tick);
  if (decided === undefined || (decided && decided.tick < startAt)) return;
  room.decided = decided;
  return room;
}

function validLobby(room: Room, world: unknown, decision: unknown) {
  return room.startAt === 0 && world === null && decision === null;
}

function readRoom(fields: readonly unknown[], tick: number) {
  if (fields.length !== 9 || !uint32(tick)) return;
  const [
    matchId,
    stage,
    rawSettings,
    rawPlay,
    rawSeats,
    startAt,
    rawWorld,
    rawDecided,
    rawHistory,
  ] = fields;
  const settings = parseSettings(rawSettings),
    play = parseSettings(rawPlay);
  if (!validMatchId(matchId) || !STAGES.includes(stage as Stage)) return;
  if (!settings || !play || !uint32(startAt)) return;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;
  const history = parseHistoryReceipts(
    rawHistory,
    tick,
    parseHistoryPlayer,
    playerKey,
    isFrontBot,
  );
  if (!history) return;
  // prettier-ignore
  const room: Room = { tick, matchId, stage: stage as Stage, seats, settings, play, startAt, world: null, decided: null, history };
  return { room, rawWorld, rawDecided };
}

/**
 * The room `encode` wrote at log tick `tick`, or undefined: every field checked, then the world against the room —
 * its players are slots 0 to 2·size − 1, its step is exactly `STEPS_PER_TICK` per log tick folded since `startAt`,
 * and the stage is "over" exactly when it has a winner. Never a partial room, and never a throw.
 */
export function decode(
  fields: readonly unknown[],
  tick: number,
): Room | undefined {
  const decoded = readRoom(fields, tick);
  if (!decoded) return;
  const { room, rawWorld, rawDecided } = decoded;
  if (room.stage === "lobby")
    return validLobby(room, rawWorld, rawDecided) ? room : undefined;
  return restoreMatch(room, rawWorld, rawDecided);
}
/**
 * 16 hex characters: two 32-bit FNV-1a passes over the canonical JSON of the log tick and the checkpoint, one
 * forward from the standard basis and one backward from another, so a collision has to fool both. The world's
 * `events` are presentation and left out (`encodeWorld` skips them).
 */
export function hash(room: Room): string {
  const text = JSON.stringify(
    [room.tick, ...encode(room)],
    (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value).sort(([a], [b]) =>
              a < b ? -1 : a > b ? 1 : 0,
            ),
          )
        : value,
  );
  let a = 0x811c9dc5,
    b = 0x050c5d1f;
  for (let i = 0, j = text.length - 1; i < text.length; i++, j--) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ text.charCodeAt(j), 0x01000193);
  }
  const hex = (h: number) => (h >>> 0).toString(16).padStart(8, "0");
  return hex(a) + hex(b);
}
