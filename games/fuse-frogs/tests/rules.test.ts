import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, JOIN, PRESENCE } from "fuse-netcode";
import {
  BOT_READ_TICKS,
  BOT_TAP_TICKS,
  MAX_FROGS,
  SHAPES,
  TAP,
  TICK_MS,
  TUNING,
  applyTap,
  bandFor,
  boardAt,
  freshRun,
  fuseFrogsGame,
  fuseFrogsView,
  isFuseFrogsEntry,
  solved,
  type Run,
} from "../src/game/index.js";
import {
  addBot,
  clearBoard,
  fold,
  minority,
  runTo,
  solo,
  started,
  tap,
} from "./fixtures/fuseFrogs.js";

const SEED = 0x1234_5678;
/** A run on board `board` with `bits` over `count` frogs and a full clock from 0. */
const runOf = (count: number, bits: number, board = 3): Run => ({
  ...freshRun(SEED, TUNING.startMs),
  board,
  count,
  bits,
  swarms: board,
});
const at = (board: number, frog: number, atMs = 1000) => ({
  board,
  frog,
  atMs,
});
const tapAll = (run: Run, frogs: number[], atMs = 1000) => {
  let cleared = 0;
  for (const frog of frogs) {
    const result = applyTap(run, at(run.board, frog, atMs), SEED);
    run = result.run;
    if (result.cleared) cleared++;
  }
  return { run, cleared };
};

test("5 amber and 2 cyan clear by tapping both cyan, or by tapping all 5 amber", () => {
  // Frogs 1 and 4 cyan, the rest amber.
  const board = runOf(7, 0b0010010);
  const cyan = tapAll(board, [1, 4]);
  assert.equal(cyan.cleared, 1);
  assert.equal(cyan.run.board, 4);
  assert.equal(cyan.run.swarms, 4);
  const amber = tapAll(board, [0, 2, 3, 5, 6]);
  assert.equal(amber.cleared, 1);
  assert.equal(amber.run.board, 4);
  assert.equal(amber.run.taps, 5);
  // The next board is the sequence's, mixed.
  const next = boardAt(SEED, 4);
  assert.equal(amber.run.bits, next.bits);
  assert.equal(amber.run.count, next.count);
  assert.ok(!solved(next.count, next.bits));
});

test("tapping a frog twice restores the board", () => {
  const board = runOf(7, 0b0010010);
  const twice = tapAll(board, [3, 3]);
  assert.equal(twice.cleared, 0);
  assert.equal(twice.run.bits, board.bits);
  assert.equal(twice.run.taps, 2);
  assert.equal(twice.run.board, board.board);
});

test("a clear adds its band's bonus once and one swarm, never past the 25 s cap", () => {
  const board = runOf(4, 0b0001, 0);
  const { run, cleared } = applyTap(board, at(0, 0, 5000), SEED);
  assert.ok(cleared);
  assert.equal(run.swarms, 1);
  assert.equal(run.deadlineMs, board.deadlineMs + bandFor(1).bonusMs);
  assert.equal(run.lastBonusMs, bandFor(1).bonusMs);
  assert.equal(run.lastClearMs, 5000);
  // A clock already near the cap is filled only to it: 25 s from the clearing tap.
  const full = { ...runOf(4, 0b0001, 0), deadlineMs: 5000 + 24_500 };
  const capped = applyTap(full, at(0, 0, 5000), SEED).run;
  assert.equal(capped.deadlineMs, 5000 + TUNING.capMs);
  assert.equal(capped.lastBonusMs, 500);
  // And one already at the cap keeps what it has.
  const over = { ...runOf(4, 0b0001, 0), deadlineMs: 5000 + TUNING.capMs };
  assert.equal(
    applyTap(over, at(0, 0, 5000), SEED).run.deadlineMs,
    5000 + TUNING.capMs,
  );
  // Bands: boards 1–4 give 1.5 s, 5–12 give 1.25 s, 13 on give 1 s.
  assert.deepEqual(
    [1, 4, 5, 12, 13, 99].map((swarm) => bandFor(swarm).bonusMs),
    [1500, 1500, 1250, 1250, 1000, 1000],
  );
});

test("taps that do not apply leave the run as it is", () => {
  const board = runOf(5, 0b00110);
  for (const wrong of [
    at(2, 0), // another board
    at(3, 5), // a frog the board does not have
    at(3, 0, board.deadlineMs), // at the deadline
    at(3, 0, board.deadlineMs + 1),
  ])
    assert.equal(applyTap(board, wrong, SEED).run, board);
  const done = { ...board, done: true };
  assert.equal(applyTap(done, at(3, 0), SEED).run, done);
});

test("the generator deals never-solved boards inside the band bounds, with varied colour, frogs and shape", () => {
  let cyanMinority = 0,
    amberMinority = 0,
    evenSplits = 0;
  const firstFrogs = new Set<number>();
  for (let seed = 1; seed <= 40; seed++) {
    let previous: number | undefined;
    for (let index = 0; index < 120; index++) {
      const board = boardAt(seed * 7919, index);
      assert.deepEqual(board, boardAt(seed * 7919, index), "pure");
      assert.equal(board.index, index);
      assert.ok(board.count >= 2 && board.count <= MAX_FROGS);
      assert.ok(board.bits >= 0 && board.bits < 2 ** board.count);
      assert.ok(!solved(board.count, board.bits), "never solved");
      assert.ok(board.shape >= 0 && board.shape < SHAPES);
      assert.ok(Number.isInteger(board.layoutSeed) && board.layoutSeed >= 0);
      if (previous !== undefined)
        assert.notEqual(board.shape, previous, "consecutive shapes differ");
      previous = board.shape;
      const small = minority(board).length,
        half = Math.floor(board.count / 2);
      if (index === 0) {
        assert.equal(board.count, TUNING.firstBoard.frogs);
        assert.equal(small, TUNING.firstBoard.minority);
        firstFrogs.add(minority(board)[0]!);
      } else {
        const band = bandFor(index + 1);
        assert.ok(board.count >= band.minFrogs && board.count <= band.maxFrogs);
        assert.ok(
          small >= Math.min(band.minMinority, half) &&
            small <= Math.min(band.maxMinority, half),
          `minority ${small} of ${board.count} at swarm ${index + 1}`,
        );
      }
      if (small * 2 === board.count) evenSplits++;
      else if (minority(board).every((frog) => (board.bits >> frog) & 1))
        cyanMinority++;
      else amberMinority++;
    }
  }
  assert.ok(cyanMinority > 500 && amberMinority > 500, "both colours lead");
  assert.ok(evenSplits > 0, "an even board may split equally");
  assert.equal(firstFrogs.size, 4, "the first board's odd frog moves");
  assert.notDeepEqual(boardAt(1, 5), boardAt(2, 5), "the seed matters");
});

test("solo starts at once: the first board takes taps from the start tick, and a clear lands once", () => {
  const room = solo();
  assert.equal(room.stage, "running");
  assert.equal(room.solo, true);
  assert.equal(room.startMs, 50);
  const view = fuseFrogsView(room);
  assert.equal(view.countdown, false);
  assert.equal(view.players.length, 1, "no bots");
  const run = room.runs.solo!;
  assert.equal(run.deadlineMs, 50 + TUNING.startMs);
  assert.equal(run.count, 4);
  const events = clearBoard(room, "solo", "solo");
  assert.deepEqual(
    events.filter((event) => event.type === "clear"),
    [{ type: "clear", id: "solo", swarms: 1, bonusMs: 1500 }],
  );
  assert.equal(room.runs.solo!.deadlineMs, 50 + TUNING.startMs + 1500);
  assert.equal(room.runs.solo!.bits, boardAt(room.seed, 1).bits);
});

test("same-tick and old-board taps never clear twice or flip a frog on the new board", () => {
  const room = solo(),
    run = room.runs.solo!,
    [odd] = minority(run),
    other = (odd! + 1) % run.count;
  const atMs = room.tick * TICK_MS;
  // The clearing tap twice in one tick, and a stray tap naming the old board.
  const events = fold(
    room,
    {
      solo: [
        tap(0, odd!, atMs),
        tap(0, odd!, atMs + 5),
        tap(0, other, atMs + 6),
      ],
    },
    "solo",
  );
  assert.equal(events.filter((event) => event.type === "clear").length, 1);
  const after = room.runs.solo!;
  assert.equal(after.board, 1);
  assert.equal(after.swarms, 1);
  assert.equal(after.taps, 1);
  assert.equal(after.bits, boardAt(room.seed, 1).bits);
  // And again a tick later.
  fold(room, { solo: [tap(0, odd!, atMs + 60)] }, "solo");
  assert.deepEqual(room.runs.solo, after);
});

test("a tap stamped just before the deadline counts in the deadline tick; one at or after it does not", () => {
  const counted = solo(),
    deadline = counted.runs.solo!.deadlineMs,
    last = Math.ceil(deadline / TICK_MS);
  runTo(counted, last - 1, "solo");
  const board = counted.runs.solo!;
  fold(
    counted,
    { solo: minority(board).map((frog) => tap(0, frog, deadline - 1)) },
    "solo",
  );
  assert.equal(counted.runs.solo!.swarms, 1);
  assert.equal(counted.runs.solo!.done, false);
  assert.equal(counted.runs.solo!.deadlineMs, deadline + 1500);
  // A device stamping later than its tick is clamped into it.
  const clamped = solo();
  runTo(clamped, last - 1, "solo");
  fold(
    clamped,
    { solo: [tap(0, minority(board)[0]!, deadline + 500)] },
    "solo",
  );
  assert.equal(clamped.runs.solo!.swarms, 1);

  const late = solo();
  runTo(late, last - 1, "solo");
  // The deadline tick passes without a tap: the run is done, and the match with it.
  const events = fold(late, {}, "solo");
  assert.ok(late.runs.solo!.done);
  assert.equal(late.stage, "over");
  assert.deepEqual(
    events.map((event) => event.type),
    ["done", "match"],
  );
  fold(late, { solo: [tap(0, minority(board)[0]!, deadline)] }, "solo");
  assert.equal(late.runs.solo!.swarms, 0);
  assert.equal(late.runs.solo!.taps, 0);
});

test("a room counts down 3 s: taps before the boards open are refused", () => {
  const room = started();
  assert.equal(room.startMs, 50 + TUNING.roomCountdownMs);
  assert.equal(room.runs.a!.deadlineMs, room.startMs + TUNING.startMs);
  assert.ok(fuseFrogsView(room).countdown);
  const early = room.runs.a!;
  fold(room, { a: [tap(0, minority(early)[0]!, room.tick * TICK_MS)] });
  assert.deepEqual(room.runs.a, early, "refused in the countdown");
  runTo(room, room.startMs / TICK_MS);
  assert.equal(fuseFrogsView(room).countdown, false);
  clearBoard(room, "a");
  assert.equal(room.runs.a!.swarms, 1);
  assert.equal(room.runs.b!.swarms, 0, "b's board is b's own");
  // b meets the very board a cleared.
  assert.deepEqual(
    { ...room.runs.b, deadlineMs: 0 },
    {
      ...freshRun(room.seed, 0),
      deadlineMs: 0,
    },
  );
});

test("the match ends when every run still here is done, ranked by swarms, then the earlier last clear, then slot", () => {
  const room = started();
  runTo(room, room.startMs / TICK_MS);
  clearBoard(room, "b");
  clearBoard(room, "a");
  // Equal swarms: b cleared first.
  let view = fuseFrogsView(room);
  assert.deepEqual(
    view.players.map((player) => [player.id, player.rank]),
    [
      ["a", 2],
      ["b", 1],
    ],
  );
  runTo(room, 10_000);
  assert.equal(room.stage, "over");
  assert.equal(room.winner, "b");
  assert.equal(room.endTick, Math.ceil(room.runs.b!.deadlineMs / TICK_MS));
  assert.deepEqual(room.present, ["a", "b"]);
  view = fuseFrogsView(room);
  assert.equal(view.winnerId, "b");
  // No swarms at all: the lower slot leads.
  const idle = started();
  runTo(idle, 10_000);
  assert.equal(idle.winner, "a");
});

test("a player who leaves no longer holds the match open, and a seat taken late has no run", () => {
  const room = started();
  runTo(room, room.startMs / TICK_MS);
  clearBoard(room, "b");
  fold(room, { a: [[JOIN, "c", "Cy", 2, "owl", 1]] });
  const view = fuseFrogsView(room);
  const late = view.players.find((player) => player.id === "c")!;
  assert.equal(late.playing, false);
  assert.equal(late.rank, 0);
  assert.equal(room.runs.c, undefined);
  fold(room, { b: [[PRESENCE, "b", false, 1]] });
  runTo(room, Math.ceil(room.runs.a!.deadlineMs / TICK_MS));
  assert.equal(room.stage, "over", "a done, b gone: the match is over");
  assert.equal(room.runs.b!.done, false);
  assert.deepEqual(room.present, ["a"]);
  assert.deepEqual(room.finishers, ["a"]);
  assert.equal(room.winner, "b", "every run is ranked, a departed one too");
});

test("bots tap minority frogs at a person's cadence, inside the fold, and every replica agrees", () => {
  const play = () => {
    const room = started(undefined, [addBot("bot:1", 2), addBot("bot:2", 3)]);
    const tapsAt: number[] = [];
    let taps = 0;
    while (room.stage === "running" && room.tick < 20_000) {
      fold(room);
      const now = room.runs["bot:1"]!.taps;
      if (now !== taps) tapsAt.push(room.tick);
      taps = now;
    }
    return { room, tapsAt };
  };
  const one = play(),
    two = play();
  assert.equal(fuseFrogsGame.hash(one.room), fuseFrogsGame.hash(two.room));
  const bot = one.room.runs["bot:1"]!;
  assert.equal(one.room.stage, "over");
  assert.ok(bot.swarms >= 5, `the bot cleared boards (${bot.swarms})`);
  assert.ok(bot.done);
  const gaps = one.tapsAt
    .slice(1)
    .map((tick, index) => tick - one.tapsAt[index]!);
  assert.ok(
    Math.min(...gaps) >= BOT_TAP_TICKS[0],
    "a person's gap between taps",
  );
  assert.ok(
    Math.max(...gaps) <= Math.max(BOT_TAP_TICKS[1], BOT_READ_TICKS[1]),
    "never longer than a read",
  );
  assert.ok(
    one.tapsAt[0]! * TICK_MS > one.room.startMs,
    "no tap in the countdown",
  );
  // A bot run lasts a while but not forever: its clock is the same as everyone's.
  assert.ok(one.room.endTick - one.room.startTick < 20 * 60 * 3);
});

test("a rematch deals a new sequence to fresh runs; a one-player room may start", () => {
  const room = started();
  runTo(room, 10_000);
  const seed = room.seed;
  fold(room, { a: [[ACTION, "rematch", "m2"]] });
  assert.equal(room.stage, "running");
  assert.equal(room.matchId, "m2");
  assert.notEqual(room.seed, seed);
  assert.equal(room.runs.a!.swarms, 0);
  assert.equal(room.runs.a!.done, false);
  assert.equal(room.winner, "");
  assert.equal(fuseFrogsGame.seating.minPlayers, 1);
  assert.deepEqual(fuseFrogsGame.seating.solo, { name: "You", bots: 0 });
  assert.equal(fuseFrogsGame.rules, "fuse-frogs-1");
});

test("the entry boundary takes a tap of integers in bounds only", () => {
  assert.ok(isFuseFrogsEntry([1, 3, TAP, 0, 11, 120]));
  assert.ok(isFuseFrogsEntry([1, 3, TAP, 7, 15, 0]));
  for (const bad of [
    [1, 3, TAP, 0, 16, 120],
    [1, 3, TAP, 0, -1, 120],
    [1, 3, TAP, 0, 1.5, 120],
    [1, 3, TAP, -1, 1, 120],
    [1, 3, TAP, 0, 1, 120.5],
    [1, 3, TAP, 0, 1],
    [1, 3, TAP, 0, 1, 120, 0],
    [0, 3, TAP, 0, 1, 120],
    [1, 0, TAP, 0, 1, 120],
    [1, 3, 2, 0, 1, 120],
    [1, 3, TAP, "0", 1, 120],
  ])
    assert.equal(isFuseFrogsEntry(bad), false, JSON.stringify(bad));
});
