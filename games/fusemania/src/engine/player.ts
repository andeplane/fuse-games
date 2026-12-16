import { COLUMNS, COUNTS, MIN_SONG_MS, NO_ITEM } from "./rules.js";
import type { Steps } from "./steps.js";

/** `down`: the key is up. */
export const UP = -1_000_000_000;
/** `hold`: no hold or roll is running in the column. */
export const NO_HOLD = -1;
/** `let`: the hold is being held; or, with `AUTO`, it holds itself (a bot's, a starred rider's). */
export const KEPT = -1,
  AUTO = -2;
/** `judged`: nothing judged yet. */
export const NO_JUDGMENT = -1;

/** A power-up a rider is under: notes (or the picture) from `from` until `until`, thrown by the rider in slot `by`. */
export type Effect = [
  kind: number,
  from: number,
  until: number,
  by: number,
  intensity?: number,
];

export interface Player {
  id: string;
  bot: boolean;
  /** Which of the song's charts it plays. */
  chart: number;
  /** Per column: how many of the lane's notes are settled, hit or missed. */
  next: number[];
  /** Per column: how many of the lane's mines are behind it. */
  mine: number[];
  /** Per column: the hold or roll that is running, or `NO_HOLD`. */
  hold: number[];
  /** Per column, for the running hold: `KEPT`, `AUTO`, or when it was let go (a roll: when it was last tapped). */
  let: number[];
  /** Per column: when the key went down, or `UP`. */
  down: number[];
  /** The newest song time this rider's inputs have named: timestamps never go back. */
  last: number;
  score: number;
  combo: number;
  /** The worst judgment in the running combo (`MARVELOUS`…`COMBO_KEEPS`), or `NO_JUDGMENT` when there is none. */
  worst: number;
  best: number;
  /** How many of each judgment (`MARVELOUS`…`MINED`). */
  counts: number[];
  /** A bit per note: it was hit (and is gone from the screen). */
  hits: number[];
  /** The newest judgment, when it was given and how far off the press was (negative: early). */
  judged: number;
  judgedAt: number;
  judgedOff: number;
  /** The power-up in hand and when it was picked up. */
  item: number;
  itemAt: number;
  effects: Effect[];
  /** A shield lasts until this song time; 0 when there is none. */
  shield: number;
  /** When a shield last swallowed an attack; 0 when it never did. */
  blocked: number;
  /** Power-ups used so far. */
  used: number;
}

/** What judging one rider needs beside the rider: its chart and the match's numbers. */
export interface PlayContext {
  steps: Steps;
  /** The match's seed: every "random" outcome is a hash of it and what it is about. */
  seed: number;
  slot: number;
  /** The notes that carry a power-up, in a battle. */
  items?: ReadonlySet<number>;
  /** Where this rider stood as the tick began (`itemEdge`: below 0 ahead, above 0 behind), and how many ride. */
  edge: number;
  of: number;
}

export function createPlayer(
  id: string,
  bot: boolean,
  chart: number,
  steps: Steps,
): Player {
  const each = <T>(value: T) => Array.from({ length: COLUMNS }, () => value);
  return {
    id,
    bot,
    chart,
    next: each(0),
    mine: each(0),
    hold: each(NO_HOLD),
    let: each(KEPT),
    down: each(UP),
    last: MIN_SONG_MS,
    score: 0,
    combo: 0,
    worst: NO_JUDGMENT,
    best: 0,
    counts: Array.from({ length: COUNTS }, () => 0),
    hits: Array.from(
      { length: Math.ceil(steps.notes.length / BITS_PER_WORD) },
      () => 0,
    ),
    judged: NO_JUDGMENT,
    judgedAt: 0,
    judgedOff: 0,
    item: NO_ITEM,
    itemAt: 0,
    effects: [],
    shield: 0,
    blocked: 0,
    used: 0,
  };
}

// One unsigned 32-bit word of hit flags for every 32 chart notes.
const WORD_SHIFT = 5;
const BITS_PER_WORD = 1 << WORD_SHIFT;
const BIT_MASK = BITS_PER_WORD - 1;
export const wasHit = (hits: readonly number[], id: number): boolean =>
  ((hits[id >>> WORD_SHIFT] ?? 0) & (1 << (id & BIT_MASK))) !== 0;
const setHit = (player: Player, id: number, hit: boolean) => {
  const word = id >>> WORD_SHIFT,
    bit = 1 << (id & BIT_MASK);
  player.hits[word] =
    (hit ? player.hits[word]! | bit : player.hits[word]! & ~bit) >>> 0;
};
export const markHit = (player: Player, id: number) => setHit(player, id, true);
export const clearHit = (player: Player, id: number) =>
  setHit(player, id, false);
