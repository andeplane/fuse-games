import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, PRESENCE } from "fuse-netcode";
import {
  INPUT_LEFT,
  INPUT_RIGHT,
  MAP_IDS,
  S,
  arenaOf,
} from "../src/engine/index.js";
import * as online from "../src/online/game.js";
import {
  copy,
  decide,
  finish,
  fold,
  run,
  started,
  toPlay,
} from "./fixtures/room.js";

test("held bits steer from the latest entry on; a tap inside one tick counts; stale entries do nothing", () => {
  const room = started();
  toPlay(room);
  const idle = copy(room);
  fold(idle);
  // Held during the countdown would carry in; here `b` holds right from the first step.
  const held = copy(room);
  fold(held, { b: [[online.PLAY, "m1", 1, INPUT_RIGHT]] });
  assert.equal(held.held.b, INPUT_RIGHT);
  assert.notEqual(online.hash(held), online.hash(idle));
  assert.ok(held.world!.units[1]!.vx > idle.world!.units[1]!.vx);
  const before = held.world!.units[1]!.x;
  fold(held);
  assert.ok(held.world!.units[1]!.x > before, "still held a tick later");
  // A tap and release inside one tick moves on its first step and holds nothing after.
  const tap = copy(room);
  fold(tap, {
    a: [
      [online.PLAY, "m1", 1, INPUT_LEFT],
      [online.PLAY, "m1", 1, 0],
    ],
  });
  assert.equal(tap.held.a, undefined);
  assert.notEqual(online.hash(tap), online.hash(idle));
  // Another match's or game's entries, and a watcher's or a stranger's, are not this game's.
  const stale = copy(room);
  fold(stale, {
    a: [
      [online.PLAY, "m0", 1, INPUT_LEFT],
      [online.PLAY, "m1", 2, INPUT_LEFT],
      [online.PRESS, "m1", 2, 1, 0],
    ],
    z: [[online.PLAY, "m1", 1, INPUT_LEFT]],
  });
  assert.equal(online.hash(stale), online.hash(idle));
});

test("a press sets the edge once, on the step it names", () => {
  const room = started();
  toPlay(room);
  const folded = (bodies: unknown[][]) => {
    const next = copy(room);
    fold(next, { a: bodies });
    return next;
  };
  const idle = folded([]),
    first = folded([[online.PRESS, "m1", 1, 1, 0]]),
    last = folded([[online.PRESS, "m1", 1, 1, 2]]);
  // The Queen flaps: she rises on the step of the press, so an earlier press has her higher by the tick's end.
  const y = (r: typeof room) => r.world!.units[0]!.y;
  assert.ok(y(first) < y(last) && y(last) <= y(idle));
  assert.notEqual(online.hash(first), online.hash(last));
  assert.ok(first.world!.units[0]!.vy < idle.world!.units[0]!.vy);
  // A repeat of the ordinal in the tick is one gesture; a higher one is a second press.
  const twice = folded([
    [online.PRESS, "m1", 1, 1, 0],
    [online.PRESS, "m1", 1, 1, 2],
  ]);
  assert.equal(online.hash(twice), online.hash(first));
  const double = folded([
    [online.PRESS, "m1", 1, 1, 0],
    [online.PRESS, "m1", 1, 2, 2],
  ]);
  assert.notEqual(online.hash(double), online.hash(first));
  // A press holds the button on its own step only: nothing is held after.
  assert.equal(first.held.a, undefined);
});

test("kills, deaths and berries are credited to the people who play the slots", () => {
  // A set whose bots fight: on this map and level a Queen who stands still is killed.
  const room = started({
    ...online.DEFAULT_SETTINGS,
    botLevel: "easy",
    map: 2,
  });
  toPlay(room);
  // Runs until the bots have fought and banked; people who do nothing only die.
  const crew = online.seated(room);
  const died: Record<string, number> = {};
  while (!room.world!.winner && room.tick < 4000)
    for (const event of fold(room))
      if (event.type === "kill" && crew[event.victim])
        died[crew[event.victim]!] = (died[crew[event.victim]!] ?? 0) + 1;
  const all = Object.values(room.stats);
  // A Queen's death comes with a `queenKill` beside its `kill`: it is still one death.
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(room.stats)
        .filter(([, stats]) => stats.deaths > 0)
        .map(([id, stats]) => [id, stats.deaths]),
    ),
    died,
  );
  assert.ok(
    all.length > 0 && Object.keys(room.stats).every((id) => "ab".includes(id)),
  );
  assert.ok(all.some((stats) => stats.deaths > 0));
  assert.ok(all.every((stats) => stats.kills === 0 && stats.berries === 0));
});

test("a loose berry that fills a hive counts for that hive, and as a berry only for a sender of that team", () => {
  // Passive bots: nothing else happens in the round.
  const room = started({ ...online.DEFAULT_SETTINGS, passive: true });
  toPlay(room);
  fold(room);
  const world = room.world!;
  const hive = arenaOf(world.mapId).holes[1];
  const dropInto = ({ hole, by }: { hole: number; by: number }): void => {
    const at = hive[hole];
    assert.ok(at);
    world.loose.push({
      x: at.x,
      y: at.y + 2 * S,
      vx: 0,
      vy: 0,
      resting: false,
      wait: 0,
      by,
    });
  };
  // Ada (slot 0, team 0) sends one into team 1's hive: it fills the hole, but she banked nothing.
  dropInto({ hole: 0, by: 0 });
  let events = fold(room);
  assert.deepEqual(
    events.filter((event) => event.type === "berryKickIn"),
    [{ type: "berryKickIn", slot: 0, team: 1, hole: 0 }],
  );
  assert.equal(world.holes[1]?.[0], true);
  assert.equal(room.stats.a?.berries ?? 0, 0);
  // Bo (slot 1, team 1) sends one into his own hive: a berry to his credit.
  dropInto({ hole: 1, by: 1 });
  events = fold(room);
  assert.deepEqual(
    events.filter((event) => event.type === "berryKickIn"),
    [{ type: "berryKickIn", slot: 1, team: 1, hole: 1 }],
  );
  assert.equal(room.stats.b?.berries, 1);
  assert.equal(room.stats.a?.berries ?? 0, 0);
});

test("a set: games on rotating maps to the wins it takes, with a victory screen and a pause between", () => {
  const room = started();
  const maps = [1, 2, 3].map((round) => online.mapFor(room.play, "m1", round));
  assert.deepEqual([...maps].sort(), [...MAP_IDS]);
  assert.equal(
    online.mapFor({ ...online.DEFAULT_SETTINGS, map: 3 }, "m1", 2),
    3,
  );
  toPlay(room);
  const events = fold(room);
  assert.deepEqual(events, room.events);
  assert.notEqual(events, room.events, "the events returned are a copy");
  decide(room, 1, "snail");
  const steps = room.world!.step;
  run(room, online.OUTRO_TICKS - 1);
  assert.deepEqual([room.stage, room.results.length], ["running", 0]);
  assert.equal(room.world!.step, steps, "a decided game steps no further");
  fold(room);
  assert.deepEqual(
    [room.stage, room.score, room.winner],
    ["between", [0, 1], -1],
  );
  assert.deepEqual(room.results[0], {
    round: 1,
    mapId: maps[0],
    team: 1,
    kind: "snail",
    steps,
    tick: room.tick,
    crew: ["a", "b", "", "", "", ""],
    present: ["a", "b"],
  });
  assert.deepEqual(room.roster, {
    a: { name: "Ada", slot: 0 },
    b: { name: "Bo", slot: 1 },
  });
  assert.deepEqual(
    [room.stats.a?.games, room.stats.a?.gameWins, room.stats.b?.gameWins],
    [1, 0, 1],
  );
  assert.equal(room.resumeAt, room.tick + online.BETWEEN_TICKS);
  run(room, online.BETWEEN_TICKS - 1);
  assert.equal(room.stage, "between");
  fold(room);
  assert.deepEqual([room.stage, room.round], ["running", 2]);
  assert.deepEqual(
    [room.world!.mapId, room.world!.seed, room.endAt, room.resumeAt],
    [maps[1], online.roundSeed("m1", 2), 0, 0],
  );
  finish(room, 0);
  assert.deepEqual([room.stage, room.score], ["between", [1, 1]]);
  run(room, online.BETWEEN_TICKS);
  finish(room, 0, "economy");
  assert.deepEqual(
    [room.stage, room.score, room.winner, room.round],
    ["over", [2, 1], 0, 3],
  );
  assert.deepEqual(
    room.results.map((r) => r.mapId),
    maps,
  );
  const tick = room.tick;
  run(room, online.BETWEEN_TICKS + 5);
  assert.deepEqual(
    [room.stage, room.round, room.tick],
    ["over", 3, tick + online.BETWEEN_TICKS + 5],
  );
  // A rematch is a new set with the same seats; the lobby clears it.
  fold(room, { a: [[ACTION, "rematch", "m2"]] });
  assert.deepEqual(
    [
      room.stage,
      room.matchId,
      room.round,
      room.score,
      room.results,
      room.stats,
    ],
    ["running", "m2", 1, [0, 0], [], {}],
  );
  fold(room, { a: [[ACTION, "lobby", "m3"]] });
  assert.deepEqual(
    [room.stage, room.matchId, room.round, room.world, room.seats.size],
    ["lobby", "m3", 0, null, 2],
  );
});

test("a record freezes who sat and who was there; a one-win set is over after one game", () => {
  const room = started({ ...online.DEFAULT_SETTINGS, wins: 1 });
  toPlay(room);
  fold(room, { a: [[PRESENCE, "b", false, 1]] });
  decide(room, 0);
  run(room, online.OUTRO_TICKS);
  assert.deepEqual([room.stage, room.winner], ["over", 0]);
  assert.deepEqual(
    [room.results[0]!.crew.slice(0, 2), room.results[0]!.present],
    [["a", "b"], ["a"]],
  );
});

test("the first game of a set counts down 8 s, every later one 3 s", () => {
  assert.deepEqual(
    [
      online.countdownTicks(1),
      online.countdownTicks(2),
      online.countdownTicks(3),
    ],
    [
      online.FIRST_COUNTDOWN_TICKS,
      online.COUNTDOWN_TICKS,
      online.COUNTDOWN_TICKS,
    ],
  );
  assert.equal(online.FIRST_COUNTDOWN_TICKS, 160);
  assert.equal(online.COUNTDOWN_TICKS, 60);
});

test("a tutorial room: one second of countdown, the lesson's setup, bots that stand still, and a checkpoint that keeps all three", () => {
  assert.deepEqual(
    [online.countdownTicks(1, true), online.countdownTicks(2, true)],
    [online.QUICK_COUNTDOWN_TICKS, online.QUICK_COUNTDOWN_TICKS],
  );
  assert.equal(online.QUICK_COUNTDOWN_TICKS, 20);
  const settings = {
    ...online.DEFAULT_SETTINGS,
    map: 1 as const,
    passive: true,
    lesson: "snail" as const,
    quick: true,
  };
  const room = started(settings);
  assert.equal(room.startAt, room.tick + online.QUICK_COUNTDOWN_TICKS);
  const usual = started({ ...online.DEFAULT_SETTINGS, map: 1 });
  assert.ok(room.world!.passive && !usual.world!.passive);
  assert.ok(room.world!.snail.x < usual.world!.snail.x, "nearer Cyan's goal");
  assert.deepEqual(online.roundOptions(settings, "m1", 1), {
    seed: online.roundSeed("m1", 1),
    mapId: 1,
    botLevel: "medium",
    passive: true,
    lesson: "snail",
  });
  assert.equal(
    "lesson" in online.roundOptions(online.DEFAULT_SETTINGS, "m1", 1),
    false,
  );
  // Nobody holds a control for ten seconds of play: every bot is where it started.
  toPlay(room);
  const before = room.world!.units.map((unit) => [unit.x, unit.y]);
  run(room, 200);
  assert.deepEqual(
    room.world!.units.map((unit) => [unit.x, unit.y]),
    before,
  );
  const back = online.killerFuseGame.checkpoint.decode(
    online.killerFuseGame.checkpoint.encode(room),
    room.tick,
  );
  assert.ok(back);
  assert.equal(online.hash(back), online.hash(room));
  // A checkpoint whose world is not the passive one its settings ask for is refused.
  const lively = copy(room);
  lively.world!.passive = false;
  assert.equal(
    online.killerFuseGame.checkpoint.decode(
      online.killerFuseGame.checkpoint.encode(lively),
      room.tick,
    ),
    undefined,
  );
});
