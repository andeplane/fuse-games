/**
 * The board sequence and the one rule a tap follows. Pure: a board is a function of the match seed and its index alone,
 * so every player in a match meets the same boards in the same order, and a tap folds the same on every replica and in
 * a device's own prediction.
 */
import { bandFor, solved, type Board, type Run, type Tap } from "./model.js";
import { MAX_FROGS, SHAPES, TUNING } from "./tuning.js";

/** One log tick, in game ms. Game time is always log tick × `TICK_MS`. */
export const TICK_MS = 50;

/** A 32-bit mix of two words (murmur3's finaliser over a combined word). */
export function mix(a: number, b: number): number {
  let h = (a ^ Math.imul(b + 1, 0x9e3779b9)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** mulberry32 as a closure over a local state: draws for one board, never stored. */
function draws(state: number) {
  let a = state >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  /** An integer in [low, high]. */
  const int = (low: number, high: number) =>
    low + Math.floor((next() / 0x1_0000_0000) * (high - low + 1));
  return { next, int };
}

/**
 * Board `index` of the match seeded `seed`. The first is `TUNING.firstBoard`; later ones draw their size and minority
 * from the band of their swarm number (index + 1), the minority clamped to half the board, so an even board may split
 * equally. The minority colour and the frogs that carry it are drawn independently, so neither colour nor position
 * says which frogs to tap. Never solved.
 *
 * `shape` is `(base + index + 2·coin) mod SHAPES`: two consecutive shapes differ by 1, 3 or −1, never by a multiple of
 * `SHAPES` (any `SHAPES` ≥ 2 but 3), so consecutive boards always change silhouette, without the sequence depending on
 * earlier boards.
 */
export function boardAt(seed: number, index: number): Board {
  const random = draws(mix(seed >>> 0, index >>> 0));
  let count: number, minority: number;
  if (index === 0) {
    count = TUNING.firstBoard.frogs;
    minority = TUNING.firstBoard.minority;
  } else {
    const band = bandFor(index + 1);
    count = random.int(band.minFrogs, band.maxFrogs);
    minority = random.int(band.minMinority, band.maxMinority);
  }
  count = Math.max(2, Math.min(MAX_FROGS, count));
  minority = Math.max(1, Math.min(Math.floor(count / 2), minority));
  const colour = random.int(0, 1);
  const colours: number[] = [];
  for (let frog = 0; frog < count; frog++)
    colours.push(frog < minority ? colour : 1 - colour);
  for (let frog = count - 1; frog > 0; frog--) {
    const other = random.int(0, frog);
    [colours[frog], colours[other]] = [colours[other]!, colours[frog]!];
  }
  let bits = 0;
  for (let frog = 0; frog < count; frog++)
    if (colours[frog] === 1) bits |= 1 << frog;
  const base = mix(seed >>> 0, 0x5eed) % SHAPES;
  const shape = (base + index + 2 * random.int(0, 1)) % SHAPES;
  return { index, count, bits, shape, layoutSeed: random.next() };
}

/** A run at its first board, with `deadlineMs` on its clock. */
export function freshRun(seed: number, deadlineMs: number): Run {
  const board = boardAt(seed, 0);
  return {
    board: 0,
    count: board.count,
    bits: board.bits,
    shape: board.shape,
    layoutSeed: board.layoutSeed,
    deadlineMs,
    swarms: 0,
    taps: 0,
    lastClearMs: 0,
    lastBonusMs: 0,
    done: false,
  };
}

/**
 * One tap on `run`: flips frog `tap.frog` and, when every frog then shows one colour, clears the board once — one more
 * swarm, the cleared board's band bonus on the clock (never past `tap.atMs + capMs`, never taking time away) and the
 * next board in the sequence. A tap that does not apply (the run is done, it names another board, a frog the board
 * does not have, or a moment at or past the deadline) returns `run` itself, unchanged. Whether the match has started
 * is the fold's to check (`startMs`).
 */
export function applyTap(
  run: Run,
  tap: Tap,
  seed: number,
): { run: Run; cleared: boolean } {
  if (
    run.done ||
    tap.board !== run.board ||
    !Number.isInteger(tap.frog) ||
    tap.frog < 0 ||
    tap.frog >= run.count ||
    !(tap.atMs < run.deadlineMs)
  )
    return { run, cleared: false };
  const bits = run.bits ^ (1 << tap.frog);
  if (!solved(run.count, bits))
    return { run: { ...run, bits, taps: run.taps + 1 }, cleared: false };
  const next = boardAt(seed, run.board + 1),
    bonus = bandFor(run.board + 1).bonusMs,
    deadlineMs = Math.max(
      run.deadlineMs,
      Math.min(run.deadlineMs + bonus, tap.atMs + TUNING.capMs),
    );
  return {
    run: {
      board: next.index,
      count: next.count,
      bits: next.bits,
      shape: next.shape,
      layoutSeed: next.layoutSeed,
      deadlineMs,
      swarms: run.swarms + 1,
      taps: run.taps + 1,
      lastClearMs: tap.atMs,
      lastBonusMs: deadlineMs - run.deadlineMs,
      done: false,
    },
    cleared: true,
  };
}

/**
 * The frog a bot taps: the lowest-index frog of the smaller colour. On an equal split it flips the frogs that differ
 * from frog 0.
 */
export function botFrog(run: Pick<Run, "count" | "bits">): number {
  let cyan = 0;
  for (let frog = 0; frog < run.count; frog++) cyan += (run.bits >> frog) & 1;
  const target =
    cyan * 2 < run.count ? 1 : cyan * 2 > run.count ? 0 : 1 - (run.bits & 1);
  for (let frog = 0; frog < run.count; frog++)
    if (((run.bits >> frog) & 1) === target) return frog;
  return 0;
}
