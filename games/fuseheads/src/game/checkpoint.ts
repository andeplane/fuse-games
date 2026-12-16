import { uint32, type SeatRecord, type Stage } from "fuse-netcode";
import {
  parseHistoryPlayer,
  parseHistoryReceipts,
} from "fuse-platform/history-api";
import { levelCount } from "../levels/index.js";
import { validWorld } from "./simulation.js";
import {
  BETWEEN_TICKS,
  CAPACITY,
  MAX_RECEIPTS,
  MAX_WATCHERS,
  clockAt,
  isAvatar,
  parseSettings,
  parseSave,
  playerKey,
  validMask,
  validMatchId,
  validName,
  validLevelTeam,
  type FuseheadsRoom,
  type Participant,
} from "./rules.js";

export function encodeRoom(room: FuseheadsRoom): unknown[] {
  const seats = [...room.seats.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  return [
    [room.matchId, room.round, room.stage, room.resumeAt, room.pendingSave],
    { ...room.settings },
    seats.map((s) => [
      s.id,
      s.name,
      s.slot,
      s.avatarId,
      s.connected,
      !!s.watcher,
      s.generation,
      !!s.away,
    ]),
    room.participants.map((p) => [
      p.id,
      p.name,
      p.slot,
      p.generation,
      p.mask,
      [...p.pending],
      p.initialScore,
    ]),
    room.world && structuredClone(room.world),
    structuredClone(room.receipts),
  ];
}
const slot = (v: unknown): v is number => uint32(v) && v < CAPACITY;
function validPosition(watcher: boolean, index: unknown, avatarId: unknown) {
  return watcher
    ? index === -1 && avatarId === ""
    : slot(index) && isAvatar(avatarId);
}
function readSeat(item: unknown): SeatRecord | undefined {
  if (!Array.isArray(item) || item.length !== 8) return;
  const [id, name, index, avatarId, connected, watcher, generation, away] =
    item;
  if (
    !playerKey(id) ||
    !validName(name) ||
    typeof connected !== "boolean" ||
    typeof watcher !== "boolean" ||
    !uint32(generation) ||
    typeof away !== "boolean" ||
    (away && connected)
  )
    return;
  if (!validPosition(watcher, index, avatarId)) return;
  return {
    id,
    name,
    slot: index,
    avatarId,
    connected,
    bot: false,
    generation,
    ...(watcher ? { watcher: true } : {}),
    ...(away ? { away: true } : {}),
  };
}
function readSeats(raw: unknown): Map<string, SeatRecord> | undefined {
  if (!Array.isArray(raw) || raw.length > CAPACITY + MAX_WATCHERS) return;
  const seats = new Map<string, SeatRecord>(),
    slots = new Set<number>();
  let watchers = 0;
  for (const item of raw) {
    const seat = readSeat(item);
    if (!seat || seats.has(seat.id)) return;
    const { slot: index, watcher } = seat;
    if (watcher) {
      if (++watchers > MAX_WATCHERS) return;
    } else {
      if (slots.has(index)) return;
      slots.add(index);
    }
    seats.set(seat.id, seat);
  }
  return seats;
}
function validQueue(value: unknown): value is number[] {
  return Array.isArray(value) && value.length <= 2 && value.every(validMask);
}
function readParticipant(item: unknown): Participant | undefined {
  if (!Array.isArray(item) || item.length !== 7) return;
  const [id, name, index, generation, mask, pending, initialScore] = item;
  if (
    !playerKey(id) ||
    !validName(name) ||
    !slot(index) ||
    !uint32(generation) ||
    !validMask(mask) ||
    !validQueue(pending) ||
    !uint32(initialScore)
  )
    return;
  return {
    id,
    name,
    slot: index,
    generation,
    mask,
    pending: [...pending],
    initialScore,
  };
}
function readParticipants(raw: unknown): Participant[] | undefined {
  if (!Array.isArray(raw) || raw.length > CAPACITY) return;
  const out: Participant[] = [];
  for (const item of raw) {
    const participant = readParticipant(item);
    if (
      !participant ||
      out.some((p) => p.id === participant.id) ||
      participant.slot <= (out.at(-1)?.slot ?? -1)
    )
      return;
    out.push(participant);
  }
  return out;
}
const stages: readonly Stage[] = ["lobby", "running", "between", "over"];
function readHeader(header: unknown, localContinuation: boolean) {
  if (!Array.isArray(header) || header.length !== 5) return;
  const [matchId, round, stage, resumeAt, rawSave] = header;
  const pendingSave = rawSave === null ? null : parseSave(rawSave);
  if (
    pendingSave === undefined ||
    (pendingSave && (!localContinuation || stage !== "lobby"))
  )
    return;
  if (
    !validMatchId(matchId) ||
    !uint32(round) ||
    round < 1 ||
    !stages.includes(stage) ||
    !uint32(resumeAt)
  )
    return;
  return { matchId, round, stage: stage as Stage, resumeAt, pendingSave };
}

function readReceipts(rawReceipts: unknown, tick: number) {
  const receipts = parseHistoryReceipts(
    rawReceipts,
    clockAt(tick),
    parseHistoryPlayer,
    playerKey,
    () => false,
    MAX_RECEIPTS,
  );
  if (
    !receipts ||
    receipts.some(
      ({ result }) =>
        result.length !== 1 ||
        result.round !== undefined ||
        result.winnerId !== undefined ||
        !validLevelTeam(result.players),
    )
  )
    return;
  return receipts;
}

function seatsMatch({ seats, participants }: FuseheadsRoom) {
  return participants.every((p) => {
    const seat = seats.get(p.id);
    return seat && !seat.watcher && seat.slot === p.slot;
  });
}

function matchesLevel(
  { round, participants }: FuseheadsRoom,
  world: NonNullable<FuseheadsRoom["world"]>,
) {
  return (
    world.levelIndex === round - 1 &&
    round <= levelCount(world.pack) &&
    participants.length > 0 &&
    world.players.length === participants.length &&
    participants.every((p) => world.players.some((s) => s.slot === p.slot))
  );
}
function consistentRoom(room: FuseheadsRoom) {
  const { stage, round, world, participants, resumeAt } = room;
  if (stage === "lobby")
    return !world && !participants.length && round === 1 && resumeAt === 0;
  if (!world || !matchesLevel(room, world)) return false;
  if ((stage === "running") !== (world.outcome === "playing")) return false;
  if (stage === "running" && !seatsMatch(room)) return false;
  return validTransition(room, world);
}

function validTransition(
  { stage, round, tick, resumeAt }: FuseheadsRoom,
  world: NonNullable<FuseheadsRoom["world"]>,
) {
  if (stage === "between")
    return (
      world.outcome === "cleared" &&
      round < levelCount(world.pack) &&
      resumeAt !== 0 &&
      resumeAt <= tick + BETWEEN_TICKS
    );
  return (
    resumeAt === 0 &&
    !(
      stage === "over" &&
      world.outcome === "cleared" &&
      round < levelCount(world.pack)
    )
  );
}

export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
  localContinuation = false,
): FuseheadsRoom | undefined {
  if (!uint32(tick) || fields.length !== 6) return;
  const [header, rawSettings, rawSeats, rawParticipants, world, rawReceipts] =
    fields;
  const metadata = readHeader(header, localContinuation);
  if (!metadata) return;
  const { matchId, round, stage, resumeAt, pendingSave } = metadata;
  const settings = parseSettings(rawSettings),
    seats = readSeats(rawSeats),
    participants = readParticipants(rawParticipants);
  if (!settings || !seats || !participants) return;
  const receipts = readReceipts(rawReceipts, tick);
  if (!receipts) return;
  if (world !== null && !validWorld(world)) return;
  const room: FuseheadsRoom = {
    pendingSave,
    tick,
    matchId,
    round,
    stage,
    resumeAt,
    settings,
    seats,
    participants,
    world,
    receipts,
  };
  if (!consistentRoom(room)) return;
  room.world = world && structuredClone(world);
  return room;
}
export function hashRoom(room: FuseheadsRoom): string {
  const text = JSON.stringify(
    [room.tick, ...encodeRoom(room)],
    (_key, value: unknown) => {
      if (value && typeof value === "object" && !Array.isArray(value))
        return Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
        );
      return value;
    },
  );
  let a = 0x811c9dc5,
    b = 0x9747b28c;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
  }
  return (
    (a >>> 0).toString(16).padStart(8, "0") +
    (b >>> 0).toString(16).padStart(8, "0")
  );
}
