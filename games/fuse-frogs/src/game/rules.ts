import {
  ACTION,
  BOT,
  PRESENCE,
  SPECTATOR,
  applyManagementTick,
  entriesForGeneration,
  isManagementEntry,
  memberId,
  uint32,
  type LifecycleHooks,
  type ManagedRoom,
  type ManagementEntry,
  type SeatRecord,
  type Stage,
  type StreamEntries,
} from "fuse-netcode";
import { CAPACITY, MAX_SWARMS, validName } from "./basics.js";
import { TICK_MS, applyTap, botFrog, freshRun, mix } from "./board.js";
import type { Run, Tap } from "./model.js";
import { TUNING } from "./tuning.js";

export { seatPlayerName as seatName } from "fuse-platform/player-name";

export * from "./basics.js";

/**
 * Fuse Frogs on the shared log. Every seated player races the same board sequence (`boardAt`) on their own clock: a tap
 * flips one frog, a board whose frogs all show one colour clears and adds time, and a run ends at its deadline. The
 * match is one run (one round): it ends once every player still here is done, ranked by swarms.
 *
 * Everything here is a pure function of the room and the tick's entries, so every replica folds the same room.
 */
export const TAP = 1;

export const MAX_WATCHERS = 8;
/** Log ticks are the fixed 50 ms clock: 20 per second. */
export const TICKS_PER_SECOND = 1000 / TICK_MS;

export interface FuseFrogsSettings {
  /** One shared screen with phones as controllers. */
  display: boolean;
}
export const DEFAULT_SETTINGS: FuseFrogsSettings = { display: false };

/**
 * A tap names the board the player saw and the game ms it happened at (the device's clock, the same one that picked the
 * tick). The fold clamps `atMs` into the tick's own 50 ms.
 */
export type TapEntry = [
  seq: number,
  tick: number,
  kind: typeof TAP,
  board: number,
  frog: number,
  atMs: number,
];
export type FuseFrogsEntry = ManagementEntry<FuseFrogsSettings> | TapEntry;

export interface RosterEntry {
  name: string;
  slot: number;
}

export interface FuseFrogsRoom extends ManagedRoom<FuseFrogsSettings> {
  /** The log tick folded through; the game's clock is the same tick. */
  tick: number;
  matchId: string;
  /** Whether this is a solo room (its creator is "solo"): no countdown. Read off the fold's creator every tick. */
  solo: boolean;
  stage: Stage;
  /** The board sequence's seed, from the match id. */
  seed: number;
  /** The tick the match started at (0 before one). */
  startTick: number;
  /** Game ms the first board takes taps from: the start tick's start, plus the room countdown. */
  startMs: number;
  /** Each run this match, by player id: everyone seated and present when it started. */
  runs: Record<string, Run>;
  /** Each bot's next tap, as a log tick. */
  botNext: Record<string, number>;
  /** Everyone with a run, as they were last seated. */
  roster: Record<string, RosterEntry>;
  winner: string;
  /** The tick the match ended at (0 before). */
  endTick: number;
  /** Players with a run still here when it ended, sorted; the humans among them are the finishers. */
  present: string[];
  finishers: string[];
}

export type FuseFrogsEvent =
  | { type: "clear"; id: string; swarms: number; bonusMs: number }
  | { type: "done"; id: string; swarms: number }
  | { type: "match"; id: string };

export const AVATARS = [
  "robot",
  "cat",
  "fox",
  "alien",
  "astronaut",
  "skull",
  "octopus",
  "dragon",
  "owl",
  "slime",
] as const;
export const isAvatar = (value: unknown): value is string =>
  (AVATARS as readonly unknown[]).includes(value);

/** A match id as every replica accepts it, in a logged ACTION entry and in a checkpoint: 1–64 printable ASCII characters. */
export const validMatchId = (value: unknown): value is string =>
  typeof value === "string" && /^[\x21-\x7e]{1,64}$/.test(value);

/** A member id that is safe as a record key: never one of `Object.prototype`'s names. */
export const playerKey = (value: unknown): value is string =>
  memberId(value) && !(value in Object.prototype);

export function parseSettings(raw: unknown): FuseFrogsSettings | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return;
  const keys = Object.keys(raw);
  const { display } = raw as Partial<FuseFrogsSettings>;
  if (
    keys.length !== 1 ||
    keys[0] !== "display" ||
    typeof display !== "boolean"
  )
    return;
  return { display };
}

const payloads = {
  name: validName,
  avatar: isAvatar,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  capacity: CAPACITY,
};
/** The wire boundary for every entry: the shared management entries, and TAP with integer bounds. */
function isTapEntry(raw: unknown): raw is TapEntry {
  return (
    Array.isArray(raw) &&
    raw.length === 6 &&
    uint32(raw[0]) &&
    raw[0] > 0 &&
    uint32(raw[1]) &&
    raw[1] > 0 &&
    raw[2] === TAP &&
    uint32(raw[3]) &&
    raw[3] <= MAX_SWARMS &&
    uint32(raw[4]) &&
    raw[4] < 16 &&
    uint32(raw[5])
  );
}

export function isFuseFrogsEntry(raw: unknown): raw is FuseFrogsEntry {
  if (isManagementEntry(raw, payloads)) {
    if (raw[2] === ACTION) return validMatchId(raw[4]);
    // Member ids become record keys: one of Object.prototype's names never does.
    const at =
      raw[2] === BOT || raw[2] === SPECTATOR ? 4 : raw[2] <= PRESENCE ? 3 : -1;
    return at < 0 || playerKey((raw as unknown[])[at]);
  }
  return isTapEntry(raw);
}

/** FNV-1a over a string: the match seed every replica derives alike. */
export function seedOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
  return hash;
}

export function createRoom(
  matchId: string,
  settings: FuseFrogsSettings,
): FuseFrogsRoom {
  return {
    tick: 0,
    matchId,
    solo: false,
    stage: "lobby",
    seats: new Map(),
    settings: { ...settings },
    seed: seedOf(matchId),
    startTick: 0,
    startMs: 0,
    runs: {},
    botNext: {},
    roster: {},
    winner: "",
    endTick: 0,
    present: [],
    finishers: [],
  };
}

/** Seated players (no watchers), in slot order. */
export function players(room: FuseFrogsRoom): SeatRecord[] {
  return [...room.seats.values()]
    .filter((seat) => !seat.watcher)
    .sort((a, b) => a.slot - b.slot);
}
/** A seat that plays: a bot, or a human who is here. */
const active = (seat: SeatRecord) => seat.bot || seat.connected;
/** Whether the run of `id` still holds the match open: its player is seated and here. */
function here(room: FuseFrogsRoom, id: string): boolean {
  const seat = room.seats.get(id);
  return seat !== undefined && !seat.watcher && active(seat);
}

/** Run ids in roster slot order (then id): the order the fold visits runs. */
export function runOrder(room: FuseFrogsRoom): string[] {
  return Object.keys(room.runs).sort(
    (a, b) => room.roster[a]!.slot - room.roster[b]!.slot || (a < b ? -1 : 1),
  );
}

/**
 * Runs best first: most swarms, then the earlier last clear, then the lower slot, then the lower id. Every run counts,
 * those of players who left included.
 */
export function ranking(room: FuseFrogsRoom): string[] {
  return Object.keys(room.runs).sort((a, b) => {
    const x = room.runs[a]!,
      y = room.runs[b]!;
    return (
      y.swarms - x.swarms ||
      x.lastClearMs - y.lastClearMs ||
      room.roster[a]!.slot - room.roster[b]!.slot ||
      (a < b ? -1 : 1)
    );
  });
}

/** Ticks a bot takes over its next tap: 450–800 ms, varied by its own run so it reads as a person tapping. */
export const BOT_TAP_TICKS = [9, 16] as const;
/** Ticks a bot looks at a new board before its first tap: 800–1300 ms. */
export const BOT_READ_TICKS = [16, 26] as const;
function botDelay(
  room: FuseFrogsRoom,
  id: string,
  run: Run,
  range: readonly [number, number],
): number {
  const roll = mix(room.seed ^ seedOf(id), run.taps);
  return range[0] + (roll % (range[1] - range[0] + 1));
}

/**
 * The bot `id`'s tap at `tick`, or nothing yet: the lowest frog of the smaller colour on the board it is on, once its
 * next-act tick comes. It reads only the room, so every replica decides alike and a rollback replays it exactly.
 */
export function botTap(
  room: FuseFrogsRoom,
  id: string,
  tick: number,
): Tap | undefined {
  const run = room.runs[id];
  if (room.stage !== "running" || !run || run.done) return;
  if (tick < (room.botNext[id] ?? Infinity)) return;
  return { board: run.board, frog: botFrog(run), atMs: (tick - 1) * TICK_MS };
}

/** The taps of `seat` at `tick`, from the stream generation its seat follows, in seq order. */
function tapEntries(
  seat: SeatRecord,
  streams: ReadonlyMap<string, StreamEntries<FuseFrogsEntry>>,
  tick: number,
): TapEntry[] {
  const entries = entriesForGeneration(streams.get(seat.id), seat.generation);
  return entries
    .filter((entry): entry is TapEntry => entry[1] === tick && entry[2] === TAP)
    .sort((a, b) => a[0] - b[0]);
}

function resetMatch(room: FuseFrogsRoom, matchId: string): void {
  room.matchId = matchId;
  room.seed = seedOf(matchId);
  room.startTick = 0;
  room.startMs = 0;
  room.runs = {};
  room.botNext = {};
  room.roster = {};
  room.winner = "";
  room.endTick = 0;
  room.present = [];
  room.finishers = [];
}
/** Everyone seated and present starts a run at once (solo) or after the room countdown. */
function startRun(room: FuseFrogsRoom, tick: number): void {
  room.stage = "running";
  room.startTick = tick;
  room.startMs =
    (tick - 1) * TICK_MS + (room.solo ? 0 : TUNING.roomCountdownMs);
  for (const seat of players(room).filter(active)) {
    const run = freshRun(room.seed, room.startMs + TUNING.startMs);
    room.runs[seat.id] = run;
    room.roster[seat.id] = { name: seat.name, slot: seat.slot };
    if (seat.bot)
      room.botNext[seat.id] =
        Math.ceil(room.startMs / TICK_MS) +
        1 +
        botDelay(room, seat.id, run, BOT_READ_TICKS);
  }
}

/** Management hooks; `room.tick + 1` is the tick being folded, since management applies before the fold moves `tick`. */
export const lifecycle: LifecycleHooks<FuseFrogsRoom, FuseFrogsSettings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: "robot",
  start(room, matchId) {
    resetMatch(room, matchId);
    startRun(room, room.tick + 1);
  },
  rematch(room, matchId) {
    resetMatch(room, matchId);
    startRun(room, room.tick + 1);
  },
  lobby(room, matchId) {
    resetMatch(room, matchId);
    room.stage = "lobby";
  },
};

function endMatch(
  room: FuseFrogsRoom,
  tick: number,
  events: FuseFrogsEvent[],
): void {
  for (const id of Object.keys(room.runs)) {
    const seat = room.seats.get(id);
    if (seat && !seat.watcher)
      room.roster[id] = { name: seat.name, slot: seat.slot };
  }
  const present = Object.keys(room.runs)
    .filter((id) => here(room, id))
    .sort();
  room.present = present;
  room.finishers = present.filter((id) => !room.seats.get(id)!.bot);
  room.winner = ranking(room)[0] ?? "";
  room.endTick = tick;
  room.stage = "over";
  if (room.winner) events.push({ type: "match", id: room.winner });
}

interface TickWindow {
  tick: number;
  low: number;
  high: number;
  streams: ReadonlyMap<string, StreamEntries<FuseFrogsEntry>>;
}
function tapsFor(
  room: FuseFrogsRoom,
  id: string,
  seat: SeatRecord | undefined,
  { tick, low, high, streams }: TickWindow,
): Tap[] {
  return !seat || seat.watcher
    ? []
    : seat.bot
      ? [botTap(room, id, tick)].filter((tap) => tap !== undefined)
      : seat.connected
        ? tapEntries(seat, streams, tick).map(([, , , board, frog, at]) => ({
            board,
            frog,
            atMs: Math.max(low, Math.min(high, at)),
          }))
        : [];
}

function advanceRun(
  room: FuseFrogsRoom,
  id: string,
  window: TickWindow,
  events: FuseFrogsEvent[],
) {
  const { tick } = window;
  let run = room.runs[id]!;
  const seat = room.seats.get(id);
  const taps = tapsFor(room, id, seat, window);
  for (const tap of taps) {
    if (tap.atMs < room.startMs) continue;
    const result = applyTap(run, tap, room.seed);
    if (result.run === run) continue;
    run = result.run;
    if (result.cleared)
      events.push({
        type: "clear",
        id,
        swarms: run.swarms,
        bonusMs: run.lastBonusMs,
      });
    if (seat?.bot)
      room.botNext[id] =
        tick +
        botDelay(
          room,
          id,
          run,
          result.cleared ? BOT_READ_TICKS : BOT_TAP_TICKS,
        );
  }
  if (!run.done && run.deadlineMs <= tick * TICK_MS) {
    run = { ...run, done: true };
    events.push({ type: "done", id, swarms: run.swarms });
  }
  room.runs[id] = run;
}

/**
 * One log tick: management first, then each run in slot order — that tick's taps (a bot's own), each with `atMs`
 * clamped into the tick, then the deadline — and the match ends once every run still here is done.
 */
export function foldTick(
  room: FuseFrogsRoom,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<FuseFrogsEntry>>,
): FuseFrogsEvent[] {
  const tick = room.tick + 1,
    events: FuseFrogsEvent[] = [];
  room.solo = creatorId === "solo";
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  if (room.stage === "running") {
    const low = (tick - 1) * TICK_MS,
      high = tick * TICK_MS - 1;
    const window = { tick, low, high, streams };
    for (const id of runOrder(room)) advanceRun(room, id, window, events);
    if (
      Object.entries(room.runs).every(
        ([id, run]) => run.done || !here(room, id),
      )
    )
      endMatch(room, tick, events);
  }
  room.tick = tick;
  return events;
}
