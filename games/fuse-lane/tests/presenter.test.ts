import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, JOIN, PRESENCE } from "fuse-netcode";
import { FRESHCO, JOBHUB, MONO } from "../src/game/data/places.js";
import { fuseLaneView } from "../src/game/game.js";
import { READY, createRoom } from "../src/game/rules.js";
import { type PlayerState } from "../src/game/state.js";
import {
  boardModel,
  colorOf,
  present,
  type Viewer,
} from "../src/app/presenter.js";
import { FAST, addBot, endWeekEntry, fold, started } from "./fixtures/lane.js";
import { ADA, BO, TV, COOK } from "./fixtures/presenter.js";

test("the HUD says where you are and what is running low: food, clothes and rent", () => {
  const room = started();
  const hud = (tweak: (a: PlayerState) => void) => {
    tweak(room.players.a!);
    return present(fuseLaneView(room), ADA).hud!;
  };
  const start = hud(() => {});
  assert.equal(start.where, "Out in Fusetown");
  assert.equal(start.job, "Unemployed");
  assert.deepEqual(start.chips, [
    { label: "Groceries: 0 weeks", warn: true },
    { label: "Wearing: Casual · 6 weeks left", warn: false },
    { label: "Rent 3w", warn: false },
  ]);
  assert.equal(hud((a) => (a.dest = JOBHUB)).where, "Walking to Job Hub");
  assert.equal(
    hud((a) => Object.assign(a, { dest: -1, inside: FRESHCO })).where,
    "At FreshCo",
  );
  const fed = hud((a) => {
    a.meal = 1;
    a.clothes = [0, 1, 0];
    a.rentWeeks = 0;
    a.job = COOK;
    a.wage = 4.5;
  });
  assert.deepEqual(fed.chips, [
    { label: "Groceries: 0 weeks", warn: false },
    { label: "Meal covered this week", warn: false },
    { label: "Wearing: Smart casual · 1 week left", warn: true },
    { label: "Rent due", warn: true },
  ]);
  assert.equal(fed.job, "Line Cook, Mono Burger · $4.50/h");
  const stocked = hud((a) => {
    a.groceries = 3;
    a.clothes = [0, 0, 0];
    a.rentOwed = 1200;
  });
  assert.deepEqual(stocked.chips, [
    { label: "Groceries: 3 weeks · No fridge, spoils Monday", warn: true },
    { label: "Meal covered this week", warn: false },
    { label: "Wearing: no usable clothes", warn: true },
    { label: "Owes $1,200", warn: true },
  ]);
  assert.deepEqual(
    hud((a) => {
      a.groceries = 8;
      a.durables.fridge = { n: 1, paid: 300, cheap: true };
    }).chips[0],
    { label: "Groceries: 8 weeks · 2 weeks will spoil Monday", warn: true },
  );
  const done = hud((a) => (a.done = true));
  assert.equal(done.where, "Week over. Sleeping it off");
  assert.equal(done.done, true);
  assert.equal(present(fuseLaneView(room), ADA).canEndWeek, false);
});

test("Monday: the ticker reads the economy, READY is yours until you tap it, and the shared screen only watches", () => {
  const room = started();
  fold(room, { a: [endWeekEntry(room)], b: [endWeekEntry(room)] });
  const view = fuseLaneView(room);
  assert.equal(view.part, "briefing");
  const model = present(view, ADA);
  assert.equal(model.headline, "MONDAY · WEEK 2");
  assert.equal(model.hud!.seconds, 0);
  assert.equal(model.hud!.timer, 0);
  assert.deepEqual(model.readyEntry, [READY, 2]);
  assert.equal(model.briefing!.total, 2);
  const ticker = (economy: Partial<typeof view.economy>) =>
    present({ ...view, economy: { ...view.economy, ...economy } }, ADA)
      .briefing!.ticker;
  assert.match(
    ticker({}).find((entry) => entry.label === "Crypto")!.value,
    /^\$\d+$/,
  );
  const labels = ticker({}).map((entry) => entry.label);
  assert.deepEqual(labels, [
    "Economy",
    "City500",
    "Rate",
    "Inflation",
    "Jobless",
    "Crypto",
    "Hiring",
  ]);
  const city = (history: number[]) =>
    ticker({ history }).find((entry) => entry.label === "City500")!;
  assert.deepEqual(city([100, 104]), {
    label: "City500",
    value: "104.0",
    up: true,
  });
  assert.equal(city([104, 100]).up, false);
  assert.equal(city([100]).up, undefined);
  assert.deepEqual(city([]), {
    label: "City500",
    value: "100.0",
    up: undefined,
  });
  assert.equal(ticker({ cycle: 1 })[0]!.up, true);
  assert.deepEqual(ticker({ cycle: 3 })[0], {
    label: "Economy",
    value: "recession",
    up: false,
  });
  assert.match(ticker({}).at(-1)!.value, /^\d\/9 firms$/);

  room.players.a!.ready = true;
  const tapped = present(fuseLaneView(room), ADA);
  assert.equal(tapped.readyEntry, undefined);
  assert.equal(tapped.briefing!.ready, true);
  assert.equal(tapped.briefing!.readyCount, 1);
  const tv = present(fuseLaneView(room), TV);
  assert.equal(tv.layout, "tv");
  assert.equal(tv.briefing!.ready, false);
  assert.deepEqual(tv.briefing!.notices, []);
  assert.equal(tv.readyEntry, undefined);
  assert.equal(tv.hud, undefined);
});

test("the lobby: the host starts with two players and manages bots, a guest waits, the shared screen never picks goals", () => {
  const room = createRoom("m0", FAST);
  fold(room, { a: [[JOIN, "a", "Ada", 0, "fox", 1]] });
  const alone = present(fuseLaneView(room), ADA);
  assert.equal(alone.screen, "lobby");
  assert.equal(alone.headline, "PICK YOUR GOALS");
  assert.deepEqual(alone.lobby.members, [
    {
      id: "a",
      name: "Ada (you)",
      slot: 0,
      status: "READY",
      avatar: "fox",
      color: colorOf(0),
    },
  ]);
  assert.equal(alone.lobby.canStart, false);
  assert.equal(
    alone.lobby.note,
    "Add a bot or invite a friend: two players start a match",
  );
  assert.deepEqual(alone.lobby.goals, [50, 50, 50, 50]);
  assert.equal(
    present(fuseLaneView(room), TV).lobby.note,
    "Waiting for players",
  );

  fold(room, {
    a: [
      [JOIN, "b", "Bo", 1, "cat", 1],
      addBot("bot:1", 2),
      [4, 0, 30, 40, 50, 60],
    ],
  });
  const host = present(fuseLaneView(room), ADA).lobby;
  assert.deepEqual(
    [host.canStart, host.showStart, host.note, host.canAddBot, host.canSetWeek],
    [true, true, "", true, true],
  );
  assert.deepEqual(host.removable, ["bot:1"]);
  assert.deepEqual(host.goals, [30, 40, 50, 60]);
  assert.deepEqual(
    host.members.map((member) => member.status),
    ["READY", "READY", "BOT"],
  );
  const guest = present(fuseLaneView(room), BO).lobby;
  assert.deepEqual(
    [
      guest.canStart,
      guest.showStart,
      guest.note,
      guest.canAddBot,
      guest.removable,
    ],
    [false, false, "Waiting for the host to start", false, []],
  );
  assert.equal(guest.canPickGoals, true);
  const tv = present(fuseLaneView(room), TV);
  assert.equal(tv.lobby.canPickGoals, false);
  assert.equal(tv.askName, false);
  const stranger = present(fuseLaneView(room), { ...BO, me: "zed" });
  assert.equal(stranger.askName, true);
  assert.equal(stranger.seated, false);
  assert.equal(present(fuseLaneView(room), { ...BO, me: "" }).askName, false);
  // A solo player is called "You" already.
  room.seats.get("a")!.name = "You";
  assert.equal(present(fuseLaneView(room), ADA).lobby.members[0]!.name, "You");
  fold(room, { a: [[13, { ...FAST, display: true }]] });
  assert.equal(room.settings.display, true);
});

test("layouts: the shared screen is a TV that marks nobody's places, a seated phone in a shared room is a controller", () => {
  const room = started();
  room.players.a!.job = COOK;
  room.players.a!.wage = 4;
  const tv = present(fuseLaneView(room), TV);
  assert.equal(tv.layout, "tv");
  assert.ok(tv.board.places.every((place) => place.hours === 0 && !place.work));
  const phone = present(fuseLaneView(room), { ...ADA, shared: true });
  assert.equal(phone.layout, "controller");
  assert.equal(present(fuseLaneView(room), ADA).layout, "board");
  const board = boardModel(fuseLaneView(room), ADA);
  assert.equal(board.places[MONO]!.work, true, "your workplace is marked");
  assert.equal(board.places[FRESHCO]!.work, false);
  assert.ok(board.players.find((player) => player.id === "a")!.you);
});

test("online, once your week is over: who it still waits for, never someone who is not here, and the AI", () => {
  const room = started(FAST, [
    [JOIN, "c", "Cy", 2, "owl", 1],
    addBot("bot:1", 3),
  ]);
  assert.equal(present(fuseLaneView(room), ADA).waiting, undefined);
  fold(room, { a: [endWeekEntry(room)] });
  const left = present(fuseLaneView(room), ADA).waiting ?? "";
  assert.match(left, /^Your week is over\. Waiting for Bo and Cy · \d+s$/);
  assert.equal(present(fuseLaneView(room), BO).waiting, undefined);
  fold(room, { a: [[PRESENCE, "c", false, 1]] });
  assert.match(
    present(fuseLaneView(room), ADA).waiting ?? "",
    /Waiting for Bo ·/,
    "nobody waits for Cy, who dropped out",
  );
  // Bo finishes too, the AI is still playing: the week waits for nobody but the bot.
  room.players["bot:1"]!.done = false;
  room.players.b!.done = true;
  assert.equal(
    present(fuseLaneView(room), ADA).waiting,
    "Your week is over. The AI are finishing theirs",
  );
  // On one device the handoff card says who is next instead.
  assert.equal(
    present(fuseLaneView(room), { ...ADA, local: true }).waiting,
    undefined,
  );
});

test("a Shared TV room's host without a seat is the TV once the match runs: it keeps START, asks no name then, and shows everyone's week on a clock", () => {
  const room = createRoom("m0", { ...FAST, display: true });
  const host: Viewer = { ...ADA, me: "h", shared: true };
  fold(room, { a: [[JOIN, "a", "Ada", 0, "fox", 1]] });
  let tv = present(fuseLaneView(room), host);
  assert.equal(tv.askName, true, "in the lobby the host may still take a seat");
  assert.equal(tv.layout, "board", "the lobby is the lobby");
  assert.deepEqual(
    [tv.lobby.shared, tv.lobby.canShare],
    [true, true],
    "Shared TV is the host's tick in the room",
  );
  assert.equal(
    present(fuseLaneView(room), { ...BO, shared: true }).lobby.canShare,
    false,
    "a guest sees the choice, and cannot change it",
  );
  fold(room, { a: [[JOIN, "b", "Bo", 1, "cat", 1]] });
  tv = present(fuseLaneView(room), host);
  assert.deepEqual([tv.lobby.showStart, tv.lobby.canStart], [true, true]);
  assert.equal(tv.lobby.canPickGoals, false);
  fold(room, { a: [[ACTION, "start", "m1"]] });
  tv = present(fuseLaneView(room), host);
  assert.equal(tv.askName, false, "the TV holds no seat");
  assert.equal(tv.layout, "tv");
  assert.equal(tv.hud, undefined);
  assert.equal(tv.tv?.headline, "WEEK 1");
  assert.equal(tv.tv?.line, "Everyone is out in Fusetown");
  assert.ok((tv.tv?.seconds ?? 0) > 0 && (tv.tv?.timer ?? 0) > 0.9);
  fold(room, { a: [endWeekEntry(room)] });
  assert.equal(
    present(fuseLaneView(room), host).tv?.line,
    "1 of 2 done for the week",
  );
  // Back in the lobby the host is a device like any other again, and may take a seat.
  fold(room, { a: [[ACTION, "lobby", "m2"]] });
  tv = present(fuseLaneView(room), host);
  assert.deepEqual(
    [tv.screen, tv.layout, tv.askName],
    ["lobby", "board", true],
  );
  fold(room, { a: [[ACTION, "start", "m3"]] });
  assert.equal(present(fuseLaneView(room), host).layout, "tv");
  // The phones in that room are controllers; a joined creator would be one too.
  assert.equal(
    present(fuseLaneView(room), { ...BO, shared: true }).layout,
    "controller",
  );
  assert.equal(
    present(fuseLaneView(room), { ...ADA, shared: true }).layout,
    "controller",
  );
});

test("the lobby shows the goals you will play for: your picks, else the first person's, and the AI level", () => {
  const room = createRoom("m0", FAST);
  fold(room, {
    a: [
      [JOIN, "a", "Ada", 0, "fox", 1],
      [JOIN, "b", "Bo", 1, "cat", 1],
      [4, 0, 30, 30, 30, 30],
    ],
  });
  assert.deepEqual(
    present(fuseLaneView(room), BO).lobby.goals,
    [30, 30, 30, 30],
  );
  fold(room, { b: [[4, 0, 80, 80, 80, 80]] });
  assert.deepEqual(
    present(fuseLaneView(room), BO).lobby.goals,
    [80, 80, 80, 80],
  );
  const lobby = present(fuseLaneView(room), ADA).lobby;
  assert.deepEqual([lobby.level, lobby.canSetLevel], [FAST.level, true]);
  assert.equal(present(fuseLaneView(room), BO).lobby.canSetLevel, false);
  fold(room, { a: [[ACTION, "start", "m1"]] });
  assert.deepEqual(room.players.b!.goals, [80, 80, 80, 80]);
  assert.deepEqual(room.players.a!.goals, [30, 30, 30, 30]);
});
