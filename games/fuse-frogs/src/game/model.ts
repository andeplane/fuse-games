/**
 * CONTRACT shared by the engine, render and app agents. The engine agent implements the functions declared here (and may
 * add fields), the others build against these names. Pure, no imports outside `src/game/`.
 */
import { TUNING, type Band } from "./tuning.js";

/** One board in the match's sequence: the same for every player, from the match seed and its index alone. */
export interface Board {
  /** 0-based index in the sequence; swarm number = index + 1. */
  index: number;
  count: number;
  /** Bit i set = frog i is cyan (colour 1), clear = amber (colour 0). Never all equal. */
  bits: number;
  /** Silhouette variant 0..SHAPES-1 for the layout. */
  shape: number;
  /** Seed for the layout's small positional jitter. */
  layoutSeed: number;
}

/** One player's run as the fold keeps it and the view shows it. Times are absolute game ms (log tick × 50). */
export interface Run {
  board: number;
  count: number;
  bits: number;
  shape: number;
  layoutSeed: number;
  deadlineMs: number;
  swarms: number;
  taps: number;
  /** Game ms of the last clear (0 before one), and the bonus it gave: the "+1.5s" flyout. */
  lastClearMs: number;
  lastBonusMs: number;
  done: boolean;
}

export interface Tap {
  board: number;
  frog: number;
  atMs: number;
}

export const TAP_COLOURS = 2;
export const solved = (count: number, bits: number): boolean =>
  bits === 0 || bits === (1 << count) - 1;
/** The band whose boards swarm number `swarm` (board index + 1) is dealt from, and whose bonus clearing it gives. */
export const bandFor = (swarm: number): Band =>
  [...TUNING.bands].reverse().find((band) => swarm >= band.fromSwarm) ??
  TUNING.bands[0]!;
