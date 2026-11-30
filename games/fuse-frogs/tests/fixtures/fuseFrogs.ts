import { ACTION, BOT, JOIN, type StreamEntries } from "fuse-netcode";
import {
  DEFAULT_SETTINGS,
  TAP,
  TICK_MS,
  createRoom,
  foldTick,
  type FuseFrogsEntry,
  type FuseFrogsEvent,
  type FuseFrogsRoom,
  type FuseFrogsSettings,
  type Run,
} from "../../src/game/index.js";

/** The settings tests play with (Fuse Frogs has no speed setting: kept for older call sites). */
export const FAST: FuseFrogsSettings = DEFAULT_SETTINGS;

/** Entry bodies (everything after seq and tick) each member logs at the next tick. */
export type Bodies = Record<string, readonly unknown[][]>;
let seq = 0;
/** Folds one log tick of `bodies`, every stream at generation 1, with `creator` as the room's creator. */
export function fold(
  room: FuseFrogsRoom,
  bodies: Bodies = {},
  creator = "a",
): FuseFrogsEvent[] {
  const tick = room.tick + 1,
    streams = new Map<string, StreamEntries<FuseFrogsEntry>>();
  for (const [id, list] of Object.entries(bodies))
    streams.set(id, {
      generation: 1,
      entries: list.map((body) => [++seq, tick, ...body] as FuseFrogsEntry),
    });
  return foldTick(room, creator, streams);
}
/** Folds empty ticks until `tick` has been folded, collecting events. */
export function runTo(
  room: FuseFrogsRoom,
  tick: number,
  creator = "a",
): FuseFrogsEvent[] {
  const events: FuseFrogsEvent[] = [];
  while (room.tick < tick) events.push(...fold(room, {}, creator));
  return events;
}

/** A solo room: "solo" seated at slot 0 and started at tick 2, so its first board takes taps from 50 ms. */
export function solo(matchId = "m1"): FuseFrogsRoom {
  const room = createRoom("m0", DEFAULT_SETTINGS);
  fold(room, { solo: [[JOIN, "solo", "You", 0, "fox", 1]] }, "solo");
  fold(room, { solo: [[ACTION, "start", matchId]] }, "solo");
  return room;
}

/** A room where `a` (slot 0) and `b` (slot 1) sit, plus `extra` entries, and the match `m1` started at tick 2. */
export function started(
  settings: FuseFrogsSettings = DEFAULT_SETTINGS,
  extra: readonly unknown[][] = [],
): FuseFrogsRoom {
  const room = createRoom("m0", settings);
  fold(room, {
    a: [
      [JOIN, "a", "Ada", 0, "fox", 1],
      [JOIN, "b", "Bo", 1, "cat", 1],
      ...extra,
    ],
  });
  fold(room, { a: [[ACTION, "start", "m1"]] });
  return room;
}
export const addBot = (id: string, slot: number): unknown[] => [
  BOT,
  "add",
  id,
  `Bot ${slot + 1}`,
  slot,
];

/** A tap body for the fold: frog `frog` of board `board` at game ms `atMs`. */
export const tap = (board: number, frog: number, atMs: number): unknown[] => [
  TAP,
  board,
  frog,
  atMs,
];
/** The first tick whose 50 ms hold game ms `ms`. */
export const tickOf = (ms: number): number => Math.floor(ms / TICK_MS) + 1;

/** The frogs of the smaller colour (on an equal split, those unlike frog 0): tapping them all clears the board. */
export function minority(run: Pick<Run, "count" | "bits">): number[] {
  const frogs = [...Array(run.count).keys()],
    cyan = frogs.filter((frog) => (run.bits >> frog) & 1);
  const amber = frogs.filter((frog) => !((run.bits >> frog) & 1));
  if (cyan.length !== amber.length)
    return cyan.length < amber.length ? cyan : amber;
  return run.bits & 1 ? amber : cyan;
}

/**
 * Clears the board `id` is on with its minority frogs, all in the next tick, stamped at that tick's start; returns
 * the events.
 */
export function clearBoard(
  room: FuseFrogsRoom,
  id: string,
  creator = "a",
): FuseFrogsEvent[] {
  const run = room.runs[id]!,
    at = room.tick * TICK_MS;
  return fold(
    room,
    { [id]: minority(run).map((frog) => tap(run.board, frog, at)) },
    creator,
  );
}
