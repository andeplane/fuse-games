import { botPlay, botHitsMine } from "./chance.js";
import {
  COLUMNS,
  COMBO_KEEPS,
  DOUBLE,
  DROPPED,
  GREAT,
  HELD,
  HOLD_GRACE_MS,
  HOLD_POINTS,
  MARVELOUS,
  MINED,
  MINE_PENALTY,
  MINE_WINDOW,
  MISS,
  NO_ITEM,
  POINTS,
  ROLL_GRACE_MS,
  STAR,
  WINDOWS,
  WORST_WINDOW,
} from "./rules.js";
import { HOLD, ROLL, TAP, type StepNote, type Steps } from "./steps.js";
import { rollItem, turnedMine, under } from "./items.js";
import {
  UP,
  NO_HOLD,
  NO_JUDGMENT,
  AUTO,
  KEPT,
  markHit,
  clearHit,
  type Player,
  type PlayContext,
} from "./player.js";

export { hash } from "./chance.js";
export {
  UP,
  NO_HOLD,
  NO_JUDGMENT,
  AUTO,
  KEPT,
  createPlayer,
  wasHit,
  type Player,
  type PlayContext,
  type Effect,
} from "./player.js";
export {
  addEffect,
  attackIntensity,
  effectIntensity,
  itemEdge,
  itemWeights,
  rollItem,
  turnedMine,
  under,
} from "./items.js";

/**
 * One rider's run through a chart: where it is in each column, what it holds, its score, and the power-ups it is
 * under. Everything is decided from the song time of each press (`press`, `release`) and from how far the rider's
 * clock is known to have run (`advance`): a note nobody pressed in its window is a miss once the clock is past it.
 * The three are pure and order-insensitive in the way the fold needs: advancing to `a` and then `b` is advancing to
 * `b`, so the room (a little behind) and the rider's own screen (at the present) reach the same outcome.
 */

/** The combo is lost, and with it what its worst judgment was. */
function breakCombo(player: Player): void {
  player.combo = 0;
  player.worst = NO_JUDGMENT;
}

function blow(player: Player, at: number): void {
  player.counts[MINED]!++;
  player.score = Math.max(0, player.score - MINE_PENALTY);
  breakCombo(player);
  player.judged = MINED;
  player.judgedAt = at;
  player.judgedOff = 0;
}

/** Settles the column's running hold when its fate is known by `time` (always, when `force`). */
function settleHold(
  steps: Steps,
  player: Player,
  column: number,
  time: number,
  force = false,
): void {
  const id = player.hold[column]!;
  if (id < 0) return;
  const note = steps.notes[id]!,
    since = player.let[column]!;
  let kept: boolean | undefined;
  if (since < 0) {
    if (time >= note.endMs || force) kept = true;
  } else {
    const deadline =
      since + (note.kind === ROLL ? ROLL_GRACE_MS : HOLD_GRACE_MS);
    if (deadline >= note.endMs) kept = true;
    else if (time > deadline || force) kept = false;
  }
  if (kept === undefined) return;
  player.hold[column] = NO_HOLD;
  player.let[column] = KEPT;
  if (kept) {
    player.counts[HELD]!++;
    player.score +=
      HOLD_POINTS * (under(player.effects, DOUBLE, note.ms) ? 2 : 1);
  } else {
    player.counts[DROPPED]!++;
    // A dropped hold is drawn like a missed one: it scrolls on, dimmed.
    clearHit(player, id);
  }
}

function award(
  ctx: PlayContext,
  player: Player,
  id: number,
  note: StepNote,
  judgment: number,
  off: number,
  at: number,
  auto: boolean,
): void {
  const column = note.column;
  player.next[column]!++;
  player.counts[judgment]!++;
  if (judgment <= COMBO_KEEPS) {
    player.combo++;
    if (judgment > player.worst) player.worst = judgment;
    if (player.combo > player.best) player.best = player.combo;
  } else breakCombo(player);
  player.score +=
    POINTS[judgment]! * (under(player.effects, DOUBLE, note.ms) ? 2 : 1);
  markHit(player, id);
  player.judged = judgment;
  player.judgedAt = at;
  player.judgedOff = off;
  if (note.kind !== TAP) {
    settleHold(ctx.steps, player, column, at, true);
    player.hold[column] = id;
    player.let[column] = auto ? AUTO : note.kind === ROLL ? at : KEPT;
  }
  if (ctx.items?.has(id) && judgment <= GREAT && player.item === NO_ITEM) {
    player.item = rollItem(ctx, id);
    player.itemAt = at;
  }
}

function miss(player: Player, note: StepNote): void {
  player.next[note.column]!++;
  player.counts[MISS]!++;
  if (note.kind !== TAP) player.counts[DROPPED]!++;
  breakCombo(player);
  player.judged = MISS;
  player.judgedAt = note.ms + WORST_WINDOW;
  player.judgedOff = 0;
}

function playBotNote(
  ctx: PlayContext,
  player: Player,
  id: number,
  note: StepNote,
  lane: { column: number; turned: boolean },
) {
  if (lane.turned) {
    player.next[lane.column]!++;
    if (botHitsMine(ctx, id)) {
      blow(player, note.ms);
      markHit(player, id);
    }
    return;
  }
  const [judgment, off] = botPlay(ctx, id);
  if (judgment === MISS) miss(player, note);
  else award(ctx, player, id, note, judgment, off, note.ms + off, true);
}

function advanceLane(
  ctx: PlayContext,
  player: Player,
  column: number,
  time: number,
) {
  const { steps } = ctx;
  const lane = steps.lanes[column]!;
  for (;;) {
    const id = lane[player.next[column]!];
    if (id === undefined) break;
    const note = steps.notes[id]!;
    const starred = under(player.effects, STAR, note.ms);
    const turned =
      !starred && turnedMine(player.effects, ctx.seed, id, note, ctx.items);
    if (note.ms <= time && starred) {
      award(ctx, player, id, note, MARVELOUS, 0, note.ms, true);
      continue;
    }
    if (note.ms <= time && player.bot) {
      playBotNote(ctx, player, id, note, { column, turned });
      continue;
    }
    if (turned) {
      if (note.ms + MINE_WINDOW >= time) break;
      // Left alone: no judgment and nothing lost but the points it would have been.
      player.next[column]!++;
      continue;
    }
    if (note.ms + WORST_WINDOW >= time) break;
    miss(player, note);
  }
}

function advanceMines(
  steps: Steps,
  player: Player,
  column: number,
  time: number,
) {
  const mines = steps.mines[column]!;
  for (;;) {
    const id = mines[player.mine[column]!];
    if (id === undefined) break;
    const note = steps.notes[id]!;
    if (note.ms > time) break;
    const down = player.down[column]!;
    if (
      !player.bot &&
      down !== UP &&
      down <= note.ms &&
      !under(player.effects, STAR, note.ms)
    ) {
      blow(player, note.ms);
      markHit(player, id);
      player.mine[column]!++;
      continue;
    }
    if (note.ms + MINE_WINDOW >= time) break;
    player.mine[column]!++;
  }
}

/**
 * The rider's clock has reached `time`: every note whose last window is behind it is a miss, a hold let go too long
 * is dropped and one kept to its tail is banked, mines it held a key through go off, and a bot or a starred rider
 * hits the notes that have come due.
 */
export function advance(ctx: PlayContext, player: Player, time: number): void {
  const { steps } = ctx;
  for (let column = 0; column < COLUMNS; column++) {
    settleHold(steps, player, column, time);
    advanceLane(ctx, player, column, time);
    settleHold(steps, player, column, time);
    advanceMines(steps, player, column, time);
  }
}

/** The key of `column` went down at song time `at`. */
export function press(
  ctx: PlayContext,
  player: Player,
  column: number,
  at: number,
): void {
  advance(ctx, player, at);
  const { steps } = ctx;
  player.down[column] = at;
  const running = player.hold[column]!;
  if (running >= 0 && player.let[column]! >= 0)
    player.let[column] = steps.notes[running]!.kind === ROLL ? at : KEPT;
  const mineId = steps.mines[column]![player.mine[column]!];
  if (mineId !== undefined) {
    const mine = steps.notes[mineId]!;
    if (mine.ms - at <= MINE_WINDOW && !under(player.effects, STAR, mine.ms)) {
      blow(player, at);
      markHit(player, mineId);
      player.mine[column]!++;
    }
  }
  const id = steps.lanes[column]![player.next[column]!];
  if (id === undefined) return;
  const note = steps.notes[id]!;
  if (note.ms - at > WORST_WINDOW) return;
  const off = at - note.ms;
  if (under(player.effects, STAR, note.ms)) {
    award(ctx, player, id, note, MARVELOUS, off, at, true);
    return;
  }
  if (turnedMine(player.effects, ctx.seed, id, note, ctx.items)) {
    if (Math.abs(off) > MINE_WINDOW) return;
    player.next[column]!++;
    blow(player, at);
    markHit(player, id);
    return;
  }
  const judgment = WINDOWS.findIndex((window) => Math.abs(off) <= window);
  // `advance` has already missed every note further behind than the last window.
  if (judgment < 0) return;
  award(ctx, player, id, note, judgment, off, at, false);
}

/** The key of `column` came up at song time `at`. */
export function release(
  ctx: PlayContext,
  player: Player,
  column: number,
  at: number,
): void {
  advance(ctx, player, at);
  player.down[column] = UP;
  const running = player.hold[column]!;
  if (
    running >= 0 &&
    ctx.steps.notes[running]!.kind === HOLD &&
    player.let[column] === KEPT
  )
    player.let[column] = at;
}

/** The end of the song: everything still open is settled. */
export function finish(ctx: PlayContext, player: Player, time: number): void {
  advance(ctx, player, time);
  for (let column = 0; column < COLUMNS; column++)
    settleHold(ctx.steps, player, column, time, true);
}
