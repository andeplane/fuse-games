import {
  hashCheckpointJson,
  uint32,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import { readRuns } from "./checkpoint-runs.js";
import { TICK_MS } from "./board.js";
import type { Run } from "./model.js";
import {
  CAPACITY,
  MAX_WATCHERS,
  isAvatar,
  parseSettings,
  playerKey,
  players,
  ranking,
  runOrder,
  validMatchId,
  validName,
  type FuseFrogsRoom,
} from "./rules.js";
import { TUNING } from "./tuning.js";

/**
 * The room as snapshot fields, and back. `decode` checks every field and how the fields fit together — each run against
 * the board sequence its seed deals — and builds a fresh room only once all of them pass: a corrupt or hostile snapshot
 * yields `undefined`, never part of a room. What follows from other fields (the seed, a board's size and silhouette) is
 * not carried but derived again.
 */
const STAGES: readonly Stage[] = ["lobby", "running", "over"];
export function encodeRoom(room: FuseFrogsRoom): unknown[] {
  return [
    [
      room.matchId,
      room.stage,
      room.solo,
      room.startTick,
      room.startMs,
      room.winner,
      room.endTick,
    ],
    players(room)
      .concat([...room.seats.values()].filter((seat) => seat.watcher))
      .map((seat) => [
        seat.id,
        seat.name,
        seat.slot,
        seat.avatarId,
        seat.connected,
        seat.watcher === true ? "watcher" : seat.bot,
        seat.generation ?? null,
      ]),
    { ...room.settings },
    runOrder(room).map((id) => {
      const run = room.runs[id]!,
        entry = room.roster[id]!;
      return [
        id,
        entry.name,
        entry.slot,
        run.board,
        run.bits,
        run.deadlineMs,
        run.taps,
        run.lastClearMs,
        run.lastBonusMs,
        run.done,
        room.botNext[id] ?? null,
      ];
    }),
    [room.present, room.finishers],
  ];
}

const optionalId = (value: unknown): value is string =>
  value === "" || playerKey(value);

function validPosition(watcher: boolean, slot: unknown, avatarId: unknown) {
  return watcher
    ? slot === -1 && avatarId === ""
    : uint32(slot) && slot < CAPACITY && isAvatar(avatarId);
}

function decodeSeat(raw: unknown): SeatRecord | undefined {
  if (!Array.isArray(raw) || raw.length !== 7) return;
  const [id, name, slot, avatarId, connected, role, generation] = raw;
  const watcher = role === "watcher";
  if (
    !playerKey(id) ||
    !validName(name) ||
    !validPosition(watcher, slot, avatarId) ||
    typeof connected !== "boolean" ||
    (!watcher && typeof role !== "boolean") ||
    // A bot follows no stream; every human seat and watcher follows one.
    (role === true ? generation !== null : !uint32(generation))
  )
    return;
  return {
    id,
    name,
    slot,
    avatarId,
    connected,
    bot: role === true,
    ...(watcher ? { watcher } : {}),
    ...(generation === null ? {} : { generation }),
  };
}

/** A sorted list of distinct known ids, at most a room's seats. */
function idList(
  raw: unknown,
  known: ReadonlySet<string>,
): string[] | undefined {
  if (
    !Array.isArray(raw) ||
    raw.length > CAPACITY ||
    !raw.every(
      (id, index) =>
        typeof id === "string" &&
        known.has(id) &&
        (index === 0 || (raw[index - 1] as string) < id),
    )
  )
    return;
  return [...(raw as string[])];
}

function readHeader(header: readonly unknown[], rawSettings: unknown) {
  const [matchId, stage, solo, startTick, startMs, winner, endTick] = header;
  const settings = parseSettings(rawSettings);
  if (
    !validMatchId(matchId) ||
    !STAGES.includes(stage as Stage) ||
    typeof solo !== "boolean" ||
    !uint32(startTick) ||
    !uint32(startMs) ||
    !uint32(endTick) ||
    !optionalId(winner) ||
    !settings
  )
    return;
  return {
    matchId,
    stage: stage as Stage,
    solo,
    startTick,
    startMs,
    winner,
    endTick,
    settings,
  };
}

type Header = NonNullable<ReturnType<typeof readHeader>>;

function validClock(
  { stage, startTick, startMs, endTick, solo }: Header,
  rawRuns: readonly unknown[],
  tick: number,
) {
  const lobby = stage === "lobby",
    over = stage === "over";
  if (
    lobby
      ? startTick !== 0 || startMs !== 0 || rawRuns.length !== 0
      : startTick < 1 ||
        startTick > tick ||
        startMs !==
          (startTick - 1) * TICK_MS + (solo ? 0 : TUNING.roomCountdownMs)
  )
    return false;
  if (over ? endTick < startTick || endTick > tick : endTick !== 0)
    return false;
  // A running match has runs: one without any ends on the tick it starts.
  if (stage === "running" && rawRuns.length === 0) return false;
  return true;
}

function readSeats(rawSeats: readonly unknown[]) {
  const seats = new Map<string, SeatRecord>(),
    slots = new Set<number>();
  let watchers = 0;
  for (const raw of rawSeats) {
    const seat = decodeSeat(raw);
    if (!seat || seats.has(seat.id)) return;
    if (seat.watcher) watchers++;
    else if (slots.has(seat.slot)) return;
    else slots.add(seat.slot);
    seats.set(seat.id, seat);
  }
  if (watchers > MAX_WATCHERS) return;
  return seats;
}

function readEnd(
  rawEnd: readonly unknown[],
  runs: Record<string, Run>,
  over: boolean,
) {
  const known = new Set(Object.keys(runs));
  const present = idList(rawEnd[0], known),
    finishers = idList(rawEnd[1], known);
  if (
    !present ||
    !finishers ||
    !finishers.every((id) => present.includes(id)) ||
    (!over && (present.length > 0 || finishers.length > 0))
  )
    return;
  return { present, finishers };
}
function readFields(fields: readonly unknown[]) {
  const [header, rawSeats, rawSettings, rawRuns, rawEnd] = fields;
  if (
    !Array.isArray(header) ||
    header.length !== 7 ||
    !Array.isArray(rawSeats) ||
    rawSeats.length > CAPACITY + MAX_WATCHERS ||
    !Array.isArray(rawRuns) ||
    rawRuns.length > CAPACITY ||
    !Array.isArray(rawEnd) ||
    rawEnd.length !== 2
  )
    return;
  return { header, rawSeats, rawSettings, rawRuns, rawEnd };
}

export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): FuseFrogsRoom | undefined {
  if (fields.length !== 5 || !uint32(tick)) return;
  const parts = readFields(fields);
  if (!parts) return;
  const { header, rawSeats, rawSettings, rawRuns, rawEnd } = parts;
  const head = readHeader(header, rawSettings);
  if (!head || !validClock(head, rawRuns, tick)) return;
  const {
    matchId,
    stage,
    solo,
    startTick,
    startMs,
    winner,
    endTick,
    settings,
  } = head;
  const seats = readSeats(rawSeats);
  if (!seats) return;
  const state = readRuns(rawRuns, seats, head, tick);
  if (!state) return;
  const { seed, runs, botNext, roster } = state;
  const over = stage === "over";
  const results = readEnd(rawEnd, runs, over);
  if (!results) return;
  const { present, finishers } = results;
  const room: FuseFrogsRoom = {
    tick,
    matchId,
    solo,
    stage: stage as Stage,
    seats,
    settings,
    seed,
    startTick,
    startMs,
    runs,
    botNext,
    roster,
    winner,
    endTick,
    present,
    finishers,
  };
  // The winner is the best run, exactly when the match is over.
  if (winner !== (over ? (ranking(room)[0] ?? "") : "")) return;
  return room;
}

/** Canonical JSON (sorted keys, seats in slot then id order), then FNV-1a in two lanes: 16 hex characters. */
export function hashRoom(room: FuseFrogsRoom): string {
  const seats = [...room.seats.values()].sort(
    (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return hashCheckpointJson({ ...room, seats });
}
