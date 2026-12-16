import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, JOIN } from "fuse-netcode";
import { MAX_WEEKS } from "../src/game/basics.js";
import { fuseLaneView } from "../src/game/game.js";
import { BRIEFING, HANDOFF, type FuseLaneRoom } from "../src/game/room.js";
import { END_WEEK, READY, createRoom } from "../src/game/rules.js";
import { present, type Viewer } from "../src/app/presenter.js";
import {
  TURNS,
  addBot,
  endWeekEntry,
  fold,
  nextWeek,
  ready,
  runWhile,
  started,
} from "./fixtures/lane.js";
import { ADA, BO, TV } from "./fixtures/presenter.js";

const DEVICE: Viewer = {
  me: "",
  host: true,
  solo: true,
  display: false,
  shared: false,
  local: true,
};

/** A match that ends on Monday of week 2 with `winners` meeting every goal. */
function finished(room: FuseLaneRoom, winners: string[]): FuseLaneRoom {
  for (const id of winners) {
    const player = room.players[id]!;
    player.goals = [10, 10, 10, 10];
    player.cash = 1000;
    player.happiness = 20;
    player.courses[0] = 10;
    player.job = id === "a" ? 0 : 1;
    player.wage = 4;
    player.dep = 30;
  }
  play(room);
  assert.equal(room.stage, "over");
  return room;
}

/** Plays the match out: every human calls each week as soon as it is theirs, and taps READY on Monday. */
function play(room: FuseLaneRoom): void {
  for (let n = 0; n < 5000 && room.stage === "running"; n++) {
    const humans = ["a", "b"].filter((id) => room.players[id]),
      current = room.order[room.turn] ?? "";
    if (room.phase === HANDOFF)
      fold(room, { [current]: [[READY, room.week, room.turn]] });
    else if (room.phase === BRIEFING)
      fold(room, Object.fromEntries(humans.map((id) => [id, [ready(room)]])));
    else {
      const up = room.settings.turns
        ? humans.filter((id) => id === current)
        : humans;
      fold(
        room,
        Object.fromEntries(up.map((id) => [id, [endWeekEntry(room)]])),
      );
    }
  }
}

test("results online: you win, someone else wins, the leader after the week limit, and a guest waits for a rematch", () => {
  const room = finished(started(), ["a"]);
  const mine = present(fuseLaneView(room), ADA);
  assert.equal(mine.screen, "over");
  assert.equal(mine.result!.title, "YOU WIN!");
  assert.equal(mine.result!.waiting, "");
  assert.equal(mine.headline, "");
  const [first, second] = mine.result!.rows;
  assert.deepEqual(
    [first!.place, first!.name, first!.you, first!.bot, first!.finished],
    [1, "Ada", true, false, 2],
  );
  assert.equal(first!.goals, 100);
  assert.ok(first!.netWorth > 0);
  assert.deepEqual(
    [second!.place, second!.name, second!.you, second!.finished],
    [2, "Bo", false, 0],
  );
  assert.ok(second!.goals < 100);
  assert.equal(mine.result!.winnerSlot, first!.slot);
  assert.equal(mine.result!.local, false);
  assert.equal(mine.result!.weeks, room.week);
  const theirs = present(fuseLaneView(room), BO);
  assert.equal(theirs.result!.title, "ADA WINS");
  assert.equal(theirs.result!.host, false);
  assert.equal(
    theirs.result!.waiting,
    "Waiting for the host to start a rematch",
  );
  assert.equal(present(fuseLaneView(room), TV).result!.title, "ADA WINS");

  const long = started();
  long.week = MAX_WEEKS;
  long.players.b!.happiness = 40;
  nextWeek(long);
  assert.equal(long.stage, "over");
  assert.equal(
    present(fuseLaneView(long), ADA).result!.title,
    `BO LEADS AFTER ${MAX_WEEKS + 1} WEEKS`,
  );
});

test("results on one device: the winners by name when several people play, YOU WIN alone, or the AI that beat you", () => {
  const pair = finished(started(TURNS), ["a"]);
  assert.equal(present(fuseLaneView(pair), DEVICE).result!.title, "ADA WINS");
  const both = finished(started(TURNS), ["a", "b"]);
  const shared = present(fuseLaneView(both), DEVICE).result!;
  assert.equal(shared.title, "ADA & BO WIN");
  assert.deepEqual(
    shared.rows.map((row) => [row.place, row.you]),
    [
      [1, false],
      [1, false],
    ],
    "a shared win is a shared place, and a passed device is nobody's",
  );
  assert.deepEqual([shared.winnerSlot, shared.local], [-1, true]);

  const solo = () => {
    const room = createRoom("solo", TURNS);
    fold(room, { a: [[JOIN, "a", "Ada", 0, "fox", 1], addBot("bot:1", 1)] });
    fold(room, { a: [[ACTION, "start", "m1"]] });
    return room;
  };
  assert.equal(
    present(fuseLaneView(finished(solo(), ["a"])), DEVICE).result!.title,
    "YOU WIN!",
  );
  const lost = solo();
  const bot = lost.players["bot:1"]!;
  Object.assign(bot, {
    goals: [10, 10, 10, 10],
    cash: 1000,
    happiness: 20,
    job: 1,
    wage: 4,
    dep: 30,
  });
  bot.courses[0] = 10;
  play(lost);
  assert.equal(present(fuseLaneView(lost), DEVICE).result!.title, "BOT 2 WINS");
});

test("hot-seat score rows say who is playing, who is up next, who is done and who waits", () => {
  const room = started(TURNS, [addBot("bot:1", 2)]);
  runWhile(room, () => room.phase !== 2, 50);
  const turn = (view: ReturnType<typeof fuseLaneView>) =>
    Object.fromEntries(
      present(view, DEVICE).scores.map((row) => [row.id, row.turn]),
    );
  const first = room.order[room.turn]!,
    second = first === "a" ? "b" : "a";
  const handoff = turn(fuseLaneView(room));
  assert.equal(handoff[first], "Up next");
  assert.equal(
    handoff["bot:1"],
    room.players["bot:1"]!.done ? "Done" : "Waiting",
  );
  fold(room, { [first]: [[READY, room.week, room.turn]] });
  const playing = turn(fuseLaneView(room));
  assert.equal(playing[first], "Playing");
  assert.equal(playing[second], "Waiting");
  const model = present(fuseLaneView(room), DEVICE);
  assert.equal(
    model.hud!.name,
    room.players[first] === room.players.a ? "Ada" : "Bo",
  );
  assert.deepEqual(model.endWeekEntry, [END_WEEK, 1]);
  fold(room, { [first]: [[END_WEEK, room.week]] });
  assert.equal(turn(fuseLaneView(room))[first], "Done");
  assert.deepEqual(
    Object.values(turn(fuseLaneView(started()))),
    ["", ""],
    "no turns when everyone plays at once",
  );
});

test("a leader the view no longer lists is Someone, and never a finisher", () => {
  const room = finished(started(), ["a"]);
  const gone = { ...fuseLaneView(room), winners: ["gone"] };
  assert.equal(
    present(gone, BO).result!.title,
    `SOMEONE LEADS AFTER ${room.week} WEEKS`,
  );
});
