import type { PlayerView, WorldView } from "../../src/engine/view.js";
import {
  COLUMNS,
  MINE,
  NO_ITEM,
  SCORE_MODE,
  TAP,
  type StepNote,
  type Steps,
} from "../../src/engine/view-kit.js";
import { type DrawOptions } from "../../src/render/scene.js";

// ---- a match built by hand ----

export const each = <T>(value: T): T[] =>
  Array.from({ length: COLUMNS }, () => value);

/** A chart from `[ms, column, kind, endMs, beat]` rows. */
export function chart(
  rows: readonly (readonly [number, number, number?, number?, number?])[],
): Steps {
  const notes: StepNote[] = rows
    .map(([ms, column, kind = TAP, endMs = ms, beat = ms / 500]) => ({
      ms,
      endMs,
      column,
      kind,
      beat,
    }))
    .sort((a, b) => a.ms - b.ms || a.column - b.column);
  const lanes = each(0).map((): number[] => []),
    mines = each(0).map((): number[] => []);
  for (const [id, note] of notes.entries())
    (note.kind === MINE ? mines : lanes)[note.column]!.push(id);
  const played = notes.filter((note) => note.kind !== MINE);
  return {
    notes,
    lanes,
    mines,
    steps: played.length,
    holds: played.filter((note) => note.kind !== TAP).length,
    full: Math.max(1, played.length * 10),
    firstMs: played[0]?.ms ?? 0,
    lastMs: Math.max(0, ...played.map((note) => note.endMs)),
  };
}
/** Taps every `every` ms from `from`, walking across the columns. */
export const stream = (count: number, from = 1000, every = 250): Steps =>
  chart(
    Array.from(
      { length: count },
      (_, i) => [from + i * every, i % COLUMNS] as const,
    ),
  );

export function rider(
  slot: number,
  over: Partial<PlayerView> = {},
): PlayerView {
  return {
    id: `rider-${slot}`,
    slot,
    bot: false,
    chart: 0,
    score: 0,
    rating: 0,
    place: slot + 1,
    combo: 0,
    worst: -1,
    best: 0,
    counts: Array.from({ length: 9 }, () => 0),
    next: each(0),
    hold: each(-1),
    let: each(-1),
    down: each(false),
    hits: Array.from({ length: 64 }, () => 0),
    judged: -1,
    judgedAt: 0,
    judgedOff: 0,
    item: NO_ITEM,
    itemAt: 0,
    effects: [],
    shield: 0,
    blocked: 0,
    ...over,
  };
}
/** The bit set with these notes hit. */
export function hitting(ids: readonly number[]): number[] {
  const hits = Array.from({ length: 64 }, () => 0);
  for (const id of ids)
    hits[id >>> 5] = (hits[id >>> 5]! | (1 << (id & 31))) >>> 0;
  return hits;
}
export function world(
  players: PlayerView[],
  over: Partial<WorldView> = {},
): WorldView {
  return {
    song: "song",
    mode: SCORE_MODE,
    seed: 7,
    ms: 0,
    endMs: 60_000,
    phase: "playing",
    players,
    ...over,
  };
}
export const NAMES = ["ADA", "BEA", "CY", "DEE", "EVE"];
export function shot(
  steps: Steps | readonly Steps[],
  songMs: number,
  over: Partial<DrawOptions> = {},
): DrawOptions {
  return {
    songMs,
    beat: songMs / 500,
    bpm: 120,
    steps: "notes" in steps ? Array.from({ length: 5 }, () => steps) : steps,
    names: NAMES,
    local: 0,
    speed: 1,
    down: false,
    title: "Neon Run",
    chartNames: ["HARD", "EASY", "HARD", "EASY", "HARD"],
    itemKey: "SPACE",
    ...over,
  };
}
/** A chord on columns 0 and 1 at 1000 ms, then more. */
export const CHORD = chart([
  [1000, 0],
  [1000, 1],
  [1500, 2],
  [2000, 3],
  [2500, 0],
]);
export const struck = (
  judged: number,
  over: Partial<PlayerView> = {},
): PlayerView =>
  rider(0, {
    next: [1, 1, 0, 0],
    hits: hitting([0, 1]),
    judged,
    judgedAt: 1000,
    judgedOff: -30,
    combo: 2,
    ...over,
  });
