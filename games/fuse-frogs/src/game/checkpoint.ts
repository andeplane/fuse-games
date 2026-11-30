import {
  hashCheckpointJson,
  uint32,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import { MAX_SWARMS, MAX_TAPS } from "./basics.js";
import { TICK_MS, boardAt } from "./board.js";
import { solved, type Run } from "./model.js";
import {
  BOT_READ_TICKS,
  CAPACITY,
  MAX_WATCHERS,
  isAvatar,
  parseSettings,
  playerKey,
  players,
  ranking,
  runOrder,
  seedOf,
  validMatchId,
  validName,
  type FuseFrogsRoom,
  type RosterEntry,
} from "./rules.js";
import { TUNING } from "./tuning.js";

/**
 * The room as snapshot fields, and back. `decode` checks every field and how the fields fit together — each run against
 * the board sequence its seed deals — and builds a fresh room only once all of them pass: a corrupt or hostile snapshot
 * yields `undefined`, never part of a room. What follows from other fields (the seed, a board's size and silhouette) is
 * not carried but derived again.
 */
const STAGES: readonly Stage[] = ["lobby", "running", "over"];
const MAX_BONUS_MS = Math.max(...TUNING.bands.map((band) => band.bonusMs));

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

function decodeSeat(raw: unknown): SeatRecord | undefined {
  if (!Array.isArray(raw) || raw.length !== 7) return;
  const [id, name, slot, avatarId, connected, role, generation] = raw;
  const watcher = role === "watcher";
  if (
    !playerKey(id) ||
    !validName(name) ||
    !(watcher ? slot === -1 : uint32(slot) && slot < CAPACITY) ||
    !(watcher ? avatarId === "" : isAvatar(avatarId)) ||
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

export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): FuseFrogsRoom | undefined {
  if (fields.length !== 5 || !uint32(tick)) return;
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
    return;
  if (over ? endTick < startTick || endTick > tick : endTick !== 0) return;
  // A running match has runs: one without any ends on the tick it starts.
  if (stage === "running" && rawRuns.length === 0) return;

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

  const seed = seedOf(matchId),
    // The tick a run's clock was last judged at: the end of the match, or now.
    judged = (over ? endTick : tick) * TICK_MS,
    firstDeadline = startMs + TUNING.startMs;
  const runs: Record<string, Run> = {},
    roster: Record<string, RosterEntry> = {},
    botNext: Record<string, number> = {},
    rosterSlots = new Set<number>();
  for (const raw of rawRuns) {
    if (!Array.isArray(raw) || raw.length !== 11) return;
    const [
      id,
      name,
      slot,
      board,
      bits,
      deadlineMs,
      taps,
      lastClearMs,
      lastBonusMs,
      done,
      next,
    ] = raw;
    if (
      !playerKey(id) ||
      Object.hasOwn(runs, id) ||
      !validName(name) ||
      !uint32(slot) ||
      slot >= CAPACITY ||
      rosterSlots.has(slot) ||
      !uint32(board) ||
      board > MAX_SWARMS ||
      !uint32(bits) ||
      !uint32(deadlineMs) ||
      !uint32(taps) ||
      taps > MAX_TAPS ||
      taps < board ||
      !uint32(lastClearMs) ||
      !uint32(lastBonusMs) ||
      typeof done !== "boolean"
    )
      return;
    const dealt = boardAt(seed, board);
    if (
      bits >= 2 ** dealt.count ||
      solved(dealt.count, bits) ||
      // The clock starts full, only ever grows, and never past the cap from the last clear.
      deadlineMs < firstDeadline ||
      deadlineMs > tick * TICK_MS + TUNING.capMs ||
      (board === 0
        ? lastClearMs !== 0 || lastBonusMs !== 0 || deadlineMs !== firstDeadline
        : lastClearMs < startMs ||
          lastClearMs > judged ||
          lastClearMs >= deadlineMs ||
          // One tick of slack: a member may log same-tick taps whose ms are not in seq order.
          deadlineMs >
            Math.max(firstDeadline, lastClearMs + TUNING.capMs + TICK_MS) ||
          lastBonusMs > MAX_BONUS_MS) ||
      // A run is done exactly when its deadline has passed by the tick it was last judged at.
      done !== deadlineMs <= judged
    )
      return;
    const seat = seats.get(id);
    if (next !== null) {
      // A bot removed mid-run keeps its last next-act tick; a bot seated with a run always has one.
      if (
        !uint32(next) ||
        next >
          Math.max(tick, Math.ceil(startMs / TICK_MS)) + 1 + BOT_READ_TICKS[1]
      )
        return;
      botNext[id] = next;
    } else if (seat?.bot) return;
    rosterSlots.add(slot);
    roster[id] = { name, slot };
    runs[id] = {
      board,
      count: dealt.count,
      bits,
      shape: dealt.shape,
      layoutSeed: dealt.layoutSeed,
      deadlineMs,
      swarms: board,
      taps,
      lastClearMs,
      lastBonusMs,
      done,
    };
  }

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
