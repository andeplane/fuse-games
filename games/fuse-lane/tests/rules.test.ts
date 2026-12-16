import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, BOT } from "fuse-netcode";
import {
  BRIEFING_TICKS,
  MAX_NET_WORTH,
  UNITS_PER_HOUR,
  WEEK_UNITS,
} from "../src/game/basics.js";
import { decodeRoom, encodeRoom, hashRoom } from "../src/game/checkpoint.js";
import { KEYNEST, PLACES, ROOMSHARE } from "../src/game/data/places.js";
import { matchResult } from "../src/game/result.js";
import { BRIEFING, WEEK } from "../src/game/room.js";
import {
  END_WEEK,
  GOALS,
  READY,
  createRoom,
  isFuseLaneEntry,
} from "../src/game/rules.js";
import { doorOf, nextStep, walkSteps } from "../src/game/streets.js";
import {
  FAST,
  addBot,
  endWeekEntry,
  enter,
  fold,
  nextWeek,
  ready,
  runWhile,
  started,
  walk,
} from "./fixtures/lane.js";
import { parseFuseLaneStats } from "../src/platform.js";

test("a match starts everyone at home in week 1 with the original's starting kit", () => {
  const room = started();
  assert.equal(room.stage, "running");
  assert.equal(room.week, 1);
  assert.equal(room.phase, WEEK);
  for (const id of ["a", "b"]) {
    const player = room.players[id]!;
    assert.equal(player.pos, doorOf(ROOMSHARE));
    assert.equal(player.cash, 200);
    assert.deepEqual(player.clothes, [6, 0, 0]);
    assert.equal(player.rentWeeks, 3);
    assert.equal(player.dep, 20);
    assert.deepEqual(player.goals, [50, 50, 50, 50]);
  }
  assert.equal(room.phaseEnd - room.phaseStart, FAST.weekSeconds * 20);
});

test("walking costs one hour per 15 steps and entering costs 2 hours; avatars move 2 steps a tick along the streets", () => {
  const room = started();
  fold(room, { a: [walk(room, KEYNEST)] });
  const a = room.players.a!;
  // Roomshare to KeyNest is 13 steps west along the main road.
  const home = doorOf(ROOMSHARE);
  assert.equal(walkSteps(home, KEYNEST), 13);
  assert.equal(a.pos, nextStep(nextStep(home, KEYNEST), KEYNEST));
  assert.equal(a.dest, KEYNEST);
  runWhile(room, () => a.inside !== KEYNEST, 20);
  assert.equal(a.pos, doorOf(KEYNEST));
  assert.equal(a.time, 13 + 2 * UNITS_PER_HOUR);
  assert.equal(room.tick, 9, "7 ticks of walking after the start");
  // Walking to the place you stand at enters it at once, for the entry fee only.
  fold(room, { a: [walk(room, ROOMSHARE)] });
  const before = a.time;
  enter(room, "a", KEYNEST);
  assert.ok(a.time > before + 2 * UNITS_PER_HOUR);
});

test("the clock stops a walk at 60 hours, and that player's week is over", () => {
  const room = started();
  const a = room.players.a!;
  a.time = WEEK_UNITS - 5;
  fold(room, {
    a: [
      walk(
        room,
        PLACES.findIndex((place) => place.id === "college"),
      ),
    ],
  });
  runWhile(room, () => !a.done, 50);
  assert.equal(a.time, WEEK_UNITS);
  assert.equal(a.inside, -1);
  assert.ok(a.done);
  // A finished player's entries do nothing.
  const pos = a.pos;
  fold(room, { a: [walk(room, KEYNEST)] });
  fold(room);
  assert.equal(a.pos, pos);
});

test("the week ends when the timer runs out, and the briefing waits for READY or its own timer", () => {
  const room = started();
  const end = room.phaseEnd;
  runWhile(room, () => room.phase === WEEK, 2000);
  assert.equal(room.tick, end);
  assert.equal(room.phase, BRIEFING);
  assert.equal(room.week, 2);
  // One READY is not enough; the briefing then continues by itself.
  fold(room, { a: [ready(room)] });
  assert.equal(room.phase, BRIEFING);
  const briefing = room.phaseStart;
  runWhile(room, () => room.phase === BRIEFING, 1000);
  assert.equal(room.tick, briefing + BRIEFING_TICKS);
  assert.equal(room.phase, WEEK);
  // Stale entries for last week change nothing.
  fold(room, { a: [[2, 1]] });
  assert.equal(room.players.a!.done, false);
});

test("calling it a week ends a player's week; when everyone is done the week ends early", () => {
  const room = started();
  fold(room, { a: [endWeekEntry(room)] });
  assert.ok(room.players.a!.done);
  assert.equal(room.phase, WEEK);
  fold(room, { b: [endWeekEntry(room)] });
  assert.equal(room.phase, BRIEFING);
});

function winner(
  room: ReturnType<typeof started>,
  id: string,
  extraCash: number,
): void {
  const player = room.players[id]!;
  player.goals = [10, 10, 10, 10];
  player.cash = 1000 + extraCash;
  player.happiness = 20;
  player.courses[0] = 10;
  player.job = 0;
  player.wage = 4;
  player.dep = 30;
}

test("the goal check runs on Monday; of same-week finishers the top of the ranking wins, exact ties share", () => {
  const room = started();
  winner(room, "a", 0);
  winner(room, "b", 500);
  nextWeek(room);
  assert.equal(room.stage, "over");
  assert.deepEqual(room.ranking, ["b", "a"], "b overshoots wealth by 5 more");
  assert.deepEqual(room.winners, ["b"], "and only the top wins");
  assert.equal(room.players.a!.finished, 2);
  const result = matchResult(room)!;
  assert.equal(result.winnerId, "b");
  assert.deepEqual(
    result.players.map((row) => [row.playerId, row.roundWins]),
    [
      ["a", 0],
      ["b", 1],
    ],
  );

  const even = started();
  winner(even, "a", 0);
  winner(even, "b", 0);
  even.players.a!.durables.tv = { n: 1, paid: 525, cheap: false };
  nextWeek(even);
  assert.deepEqual(even.ranking, ["a", "b"]);
  assert.deepEqual(
    even.winners,
    ["a"],
    "equal overshoot: a's TV makes a richer, and the winner",
  );

  const tie = started();
  winner(tie, "a", 0);
  winner(tie, "b", 0);
  tie.players.b!.job = 1; // one player per position, as a checkpoint insists
  nextWeek(tie);
  assert.deepEqual(tie.winners, ["a", "b"], "an exact tie shares the win");
  assert.ok(decodeRoom(encodeRoom(tie), tie.tick), "and checkpoints");

  const nobody = started();
  winner(nobody, "a", 0);
  nobody.players.a!.goals = [10, 10, 10, 100];
  nextWeek(nobody);
  assert.equal(nobody.stage, "running");
});

test("goals are picked in the lobby and carried into the match; bots play the first human's goals", () => {
  const room = createRoom("m0", FAST);
  fold(room, { a: [[10, "a", "Ada", 0, "fox", 1], addBot("bot:1", 1)] });
  assert.ok(isFuseLaneEntry([1, 1, GOALS, 0, 80, 20, 30, 100]));
  assert.ok(!isFuseLaneEntry([1, 1, GOALS, 0, 85, 20, 30, 100]));
  // READY: Monday's has four fields, a handoff's names the turn it starts.
  assert.ok(isFuseLaneEntry([1, 1, READY, 2]));
  assert.ok(isFuseLaneEntry([1, 1, READY, 2, 3]));
  assert.ok(!isFuseLaneEntry([1, 1, READY, 2, -1]));
  assert.ok(!isFuseLaneEntry([1, 1, READY, 2, 1, 1]));
  assert.ok(!isFuseLaneEntry([1, 1, END_WEEK, 2, 1]));
  fold(room, { a: [[GOALS, 0, 80, 20, 30, 100]] });
  fold(room, { a: [[ACTION, "start", "m1"]] });
  assert.deepEqual(room.players.a!.goals, [80, 20, 30, 100]);
  assert.deepEqual(room.players["bot:1"]!.goals, [80, 20, 30, 100]);
});

test("bots play whole weeks on their own, identically on every replica", () => {
  const play = () => {
    const room = createRoom("m0", FAST);
    fold(room, {
      a: [
        addBot("bot:1", 0),
        addBot("bot:2", 1),
        [BOT, "add", "bot:3", "Bot 3", 2],
      ],
    });
    fold(room, { a: [[ACTION, "start", "bots"]] });
    runWhile(room, () => room.week < 6, 20_000);
    return room;
  };
  const one = play(),
    two = play();
  assert.equal(one.week, 6);
  assert.equal(hashRoom(one), hashRoom(two));
  const bot = one.players["bot:1"]!;
  assert.ok(bot.job >= 0, "a bot finds a job");
  assert.ok(bot.shifts > 0, "and works");
});

test("a match result clamps net worth to what the history boundary accepts", () => {
  const room = started();
  winner(room, "a", 0);
  room.players.a!.bank = 5_000_000_000;
  nextWeek(room);
  const row = matchResult(room)!.players.find((p) => p.playerId === "a")!;
  assert.equal(row.netWorth, MAX_NET_WORTH);
  assert.ok(parseFuseLaneStats({ ...row, playerId: "a".repeat(24) }, 1));
});
