import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, BOT, JOIN, SETTINGS, SPECTATOR } from "fuse-netcode";
import {
  INPUT_DOWN,
  INPUT_HELD,
  INPUT_LEFT,
  INPUT_PRESSED,
  INPUT_RIGHT,
  LESSONS,
  RULES,
} from "../src/engine/index.js";
import * as online from "../src/online/game.js";
import { botName, seatName } from "../src/online/names.js";
import { fold, started, toPlay } from "./fixtures/room.js";

test("settings: exactly bot level, map, wins, display and the three tutorial ones, each in range", () => {
  assert.deepEqual(
    online.parseSettings({ ...online.DEFAULT_SETTINGS }),
    online.DEFAULT_SETTINGS,
  );
  assert.deepEqual(
    online.parseSettings({
      quick: true,
      lesson: "snail",
      passive: true,
      display: true,
      wins: 3,
      map: 2,
      botLevel: "hard",
    }),
    {
      botLevel: "hard",
      map: 2,
      wins: 3,
      display: true,
      passive: true,
      lesson: "snail",
      quick: true,
    },
  );
  for (const lesson of LESSONS)
    assert.equal(
      online.parseSettings({ ...online.DEFAULT_SETTINGS, lesson })?.lesson,
      lesson,
    );
  for (const bad of [
    null,
    "medium",
    { ...online.DEFAULT_SETTINGS, wins: 0 },
    { ...online.DEFAULT_SETTINGS, wins: 4 },
    { ...online.DEFAULT_SETTINGS, wins: 1.5 },
    { ...online.DEFAULT_SETTINGS, map: 4 },
    { ...online.DEFAULT_SETTINGS, map: "1" },
    { ...online.DEFAULT_SETTINGS, botLevel: "insane" },
    { ...online.DEFAULT_SETTINGS, display: 1 },
    { ...online.DEFAULT_SETTINGS, extra: 1 },
    { ...online.DEFAULT_SETTINGS, passive: 0 },
    { ...online.DEFAULT_SETTINGS, quick: "yes" },
    { ...online.DEFAULT_SETTINGS, lesson: "flying" },
    { ...online.DEFAULT_SETTINGS, lesson: null },
    { botLevel: "easy", map: 0, wins: 2, display: false },
    {
      botLevel: "easy",
      map: 0,
      wins: 2,
      "display,x": true,
      passive: false,
      lesson: "",
      quick: false,
    },
  ])
    assert.equal(online.parseSettings(bad), undefined, JSON.stringify(bad));
  // A room is never created with settings its own checkpoint would refuse.
  const odd = { ...online.DEFAULT_SETTINGS, wins: 9, stray: true };
  assert.deepEqual(
    online.createRoom("m0", odd).settings,
    online.DEFAULT_SETTINGS,
  );
});

test("entries: play carries held bits, a press or an attack its ordinal and step, a seat its slot; bad fields are refused", () => {
  const all = INPUT_LEFT | INPUT_RIGHT | INPUT_DOWN | INPUT_HELD;
  assert.ok(online.isEntry([1, 5, online.PLAY, "m1", 1, all]));
  assert.ok(online.isEntry([1, 5, online.PRESS, "m1", 1, 7, 2]));
  assert.ok(online.isEntry([1, 5, online.ATTACK, "m1", 1, 8, 0]));
  assert.ok(online.isEntry([1, 5, online.SEAT, 5]));
  assert.ok(
    online.isEntry([1, 5, SETTINGS, { ...online.DEFAULT_SETTINGS, wins: 3 }]),
  );
  assert.ok(online.isEntry([1, 5, JOIN, "a", "Ada", 5, "bee", 1]));
  assert.ok(online.isEntry([1, 5, SPECTATOR, "join", "w", "Wim", 1]));
  assert.ok(online.isEntry([1, 5, ACTION, "start", "m1"]));
  for (const bad of [
    [1, 5, online.PLAY, "m1", 1, INPUT_PRESSED],
    [1, 5, online.PLAY, "m1", 1, 1.5],
    [1, 5, online.PLAY, "m1", -1, 0],
    [0, 5, online.PLAY, "m1", 1, 0],
    [1, 0, online.PLAY, "m1", 1, 0],
    [1, 5, online.PLAY, "", 1, 0],
    [1, 5, online.PLAY, "m1", 1, 0, 0],
    [1, 5, online.PRESS, "m1", 1, 0, 0],
    [1, 5, online.PRESS, "m1", 1, 7, 3],
    [1, 5, online.PRESS, "m1", 1, 7, 0.5],
    [1, 5, online.PRESS, "m1", 1, 7],
    [1, 5, online.SEAT, 6],
    [1, 5, online.SEAT, -1],
    [1, 5, online.SEAT, 1, 0],
    [1, 5, online.ATTACK, "m1", 1, 0, 0],
    [1, 5, online.ATTACK, "m1", 1, 7, 3],
    [1, 5, online.ATTACK, "m1", 1, 7],
    [1, 5, 4, "m1", 1, 7, 0],
    "entry",
    [1, 5, JOIN, "a", "Ada", 0, "wasp", 1],
    [1, 5, JOIN, "constructor", "Ada", 0, "bee", 1],
    [1, 5, JOIN, "a", "Ada", 6, "bee", 1],
    [1, 5, SPECTATOR, "join", "toString", "Wim", 1],
    [1, 5, ACTION, "start", "bad id"],
    [1, 5, BOT, "add", "bot:1", "Juno (bot)", 1],
    [1, 5, BOT, "remove", "bot:1"],
    [1, 5, SETTINGS, { ...online.DEFAULT_SETTINGS, wins: 4 }],
    [1, 5, SETTINGS, { wins: 2, botLevel: "easy" }],
  ])
    assert.ok(!online.isEntry(bad), JSON.stringify(bad));
  assert.equal(
    online.killerFuseGame.ordinal!([1, 5, online.PRESS, "m1", 1, 7, 2]),
    7,
  );
  assert.equal(
    online.killerFuseGame.ordinal!([1, 5, online.ATTACK, "m1", 1, 8, 0]),
    8,
  );
  assert.equal(
    online.killerFuseGame.ordinal!([1, 5, online.PLAY, "m1", 1, 1]),
    undefined,
  );
});

test("the game's seating: six seats, one person is enough, and names as they are seated", () => {
  const { seating } = online.killerFuseGame;
  assert.deepEqual(
    [seating.capacity, seating.minPlayers, seating.maxWatchers],
    [online.CAPACITY, 1, online.MAX_WATCHERS],
  );
  assert.equal(seating.seatName(" Queen   Bee "), "Queen   Bee");
  assert.equal(seating.seatName("x".repeat(30)), "x".repeat(18));
  assert.equal(seating.seatName("a\u0007b"), undefined);
  assert.equal(seating.seatName("   "), undefined);
  assert.equal(seatName("\ud83d Bo"), "Bo");
  assert.ok(seating.isAvatar("bee") && !seating.isAvatar("wasp"));
  assert.equal(seating.defaultAvatar, "bee");
  assert.equal(
    seating.botId(online.createRoom("m0", online.DEFAULT_SETTINGS), new Set()),
    "bot:0",
  );
  assert.equal(seating.botName(1), botName(1));
  assert.equal(botName(7), "Juno (bot)");
  assert.deepEqual(seating.solo, { name: "Player", bots: 0 });
  const shared = { ...online.DEFAULT_SETTINGS, display: true };
  assert.ok(seating.sharedScreen!(shared));
  assert.deepEqual(seating.soloSettings!(shared), online.DEFAULT_SETTINGS);
  assert.equal(online.killerFuseGame.rules, RULES);
  assert.equal(
    online.killerFuseGame.steps(
      online.createRoom("m0", online.DEFAULT_SETTINGS),
    ),
    online.STEPS_PER_TICK,
  );
  assert.equal(online.killerFuseGame.maxSteps, online.STEPS_PER_TICK);
});

test("start: people keep their slots, bots play the rest, the game counts down and then steps three times a tick", () => {
  const room = started({
    ...online.DEFAULT_SETTINGS,
    botLevel: "hard",
    map: 2,
  });
  assert.deepEqual(
    [room.stage, room.round, room.matchId, room.startAt],
    ["running", 1, "m1", room.tick + online.FIRST_COUNTDOWN_TICKS],
  );
  const world = room.world!;
  assert.deepEqual(
    [world.seed, world.mapId, world.botLevel],
    [online.roundSeed("m1", 1), 2, "hard"],
  );
  assert.deepEqual(world.humans, [true, true, false, false, false, false]);
  assert.deepEqual(online.killerFuseGame.scope(room), {
    matchId: "m1",
    round: 1,
  });
  assert.equal(online.killerFuseGame.stage(room), "running");
  assert.deepEqual(online.killerFuseGame.matchSettings!(room), room.play);
  toPlay(room);
  assert.equal(world.step, 0);
  fold(room);
  assert.equal(world.step, online.STEPS_PER_TICK);
  assert.equal(
    online.killerFuseGame.clock(room),
    room.tick * online.STEPS_PER_TICK,
  );
  // The settings of a set are fixed at its start: a change waits for the next one.
  fold(room, { a: [[SETTINGS, { ...online.DEFAULT_SETTINGS, wins: 1 }]] });
  assert.deepEqual(
    [
      room.settings.wins,
      room.play.wins,
      online.killerFuseGame.settings(room).wins,
    ],
    [1, online.DEFAULT_SETTINGS.wins, 1],
  );
});

test("a room of watchers does not start", () => {
  const room = online.createRoom("m0", online.DEFAULT_SETTINGS);
  fold(room, { a: [[SPECTATOR, "join", "a", "Ada", 1]] });
  fold(room, { a: [[ACTION, "start", "m1"]] });
  assert.deepEqual(
    [room.stage, room.matchId, room.world],
    ["lobby", "m0", null],
  );
});
