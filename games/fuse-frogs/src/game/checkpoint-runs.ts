import { uint32, type SeatRecord } from "fuse-netcode";
import { MAX_SWARMS, MAX_TAPS } from "./basics.js";
import { TICK_MS, boardAt } from "./board.js";
import { solved, type Run } from "./model.js";
import {
  BOT_READ_TICKS,
  CAPACITY,
  playerKey,
  seedOf,
  validName,
  type FuseFrogsRoom,
  type RosterEntry,
} from "./rules.js";
import { TUNING } from "./tuning.js";

type RunHeader = Pick<
  FuseFrogsRoom,
  "matchId" | "stage" | "startMs" | "endTick"
>;
const MAX_BONUS_MS = Math.max(...TUNING.bands.map((band) => band.bonusMs));

type RunClock = {
  judged: number;
  firstDeadline: number;
  tick: number;
  startMs: number;
};
type Timing = Pick<
  Run,
  "deadlineMs" | "lastClearMs" | "lastBonusMs" | "done" | "board"
>;
function validDeadline(
  { board, deadlineMs, lastClearMs, lastBonusMs, done }: Timing,
  { firstDeadline, tick, startMs, judged }: RunClock,
) {
  return !(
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
  );
}

function readBoard(
  {
    board,
    bits,
    deadlineMs,
    taps,
    lastClearMs,
    lastBonusMs,
    done,
  }: {
    board: unknown;
    bits: unknown;
    deadlineMs: unknown;
    taps: unknown;
    lastClearMs: unknown;
    lastBonusMs: unknown;
    done: unknown;
  },
  seed: number,
  clock: RunClock,
) {
  if (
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
    !validDeadline({ board, deadlineMs, lastClearMs, lastBonusMs, done }, clock)
  )
    return;
  return {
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

function readBot(
  {
    id,
    next,
    seats,
  }: { id: string; next: unknown; seats: ReadonlyMap<string, SeatRecord> },
  botNext: Record<string, number>,
  { tick, startMs }: RunClock,
) {
  const seat = seats.get(id);
  if (next !== null) {
    // A bot removed mid-run keeps its last next-act tick; a bot seated with a run always has one.
    if (
      !uint32(next) ||
      next >
        Math.max(tick, Math.ceil(startMs / TICK_MS)) + 1 + BOT_READ_TICKS[1]
    )
      return false;
    botNext[id] = next;
  } else if (seat?.bot) return false;
  return true;
}

/** Rebuild each player's board from the match seed and check it at the
 * last tick judged by the room, including any scheduled bot action. */
export function readRuns(
  rawRuns: readonly unknown[],
  seats: ReadonlyMap<string, SeatRecord>,
  head: RunHeader,
  tick: number,
) {
  const { matchId, startMs, endTick, stage } = head;
  const over = stage === "over";
  const seed = seedOf(matchId),
    // The tick a run's clock was last judged at: the end of the match, or now.
    judged = (over ? endTick : tick) * TICK_MS,
    firstDeadline = startMs + TUNING.startMs;
  const clock = { firstDeadline, tick, judged, startMs };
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
      rosterSlots.has(slot)
    )
      return;
    const run = readBoard(
      { board, bits, deadlineMs, taps, lastClearMs, lastBonusMs, done },
      seed,
      clock,
    );
    if (!run) return;
    if (!readBot({ id, next, seats }, botNext, clock)) return;
    rosterSlots.add(slot);
    roster[id] = { name, slot };
    runs[id] = run;
  }
  return { seed, runs, botNext, roster };
}
