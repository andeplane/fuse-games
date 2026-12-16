import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTION,
  LEAVE,
  PRESENCE,
  SPECTATOR,
  type StreamEntries,
} from "fuse-netcode";
import { INPUT_LEFT } from "../src/engine/index.js";
import * as online from "../src/online/game.js";
import {
  copy,
  decide,
  finish,
  fold,
  join,
  lobby,
  run,
  started,
  toPlay,
} from "./fixtures/room.js";

test("drop in, drop out: a slot is the bot's whenever its person is not there to play", () => {
  const room = started();
  toPlay(room);
  fold(room, { b: [[online.PLAY, "m1", 1, INPUT_LEFT]] });
  assert.deepEqual(online.pilots(room).slice(0, 2), ["a", "b"]);
  fold(room, { a: [[PRESENCE, "b", false, 1]] });
  assert.deepEqual(online.pilots(room).slice(0, 2), ["a", ""]);
  assert.deepEqual(online.seated(room).slice(0, 2), ["a", "b"]);
  assert.deepEqual(room.world!.humans.slice(0, 2), [true, false]);
  assert.equal(room.held.b, undefined, "an absent seat holds nothing");
  fold(room, { a: [[PRESENCE, "b", true, 1]] });
  assert.deepEqual(room.world!.humans.slice(0, 2), [true, true]);
  // A joiner mid-game takes over the bot in their slot on the tick they are seated.
  fold(room, { a: [join("c", "Cy", 4)] });
  assert.equal(room.world!.humans[4], true);
  assert.equal(online.view(room).crew[4], "c");
  // Leaving a running game marks the seat absent; the bot plays on.
  fold(room, { a: [[LEAVE, "c"]] });
  assert.equal(room.world!.humans[4], false);
  // A watcher never plays.
  fold(room, { a: [[SPECTATOR, "join", "w", "Wim", 1]] });
  assert.deepEqual(room.world!.humans, [
    true,
    true,
    false,
    false,
    false,
    false,
  ]);
  assert.deepEqual(
    [...online.killerFuseGame.members(room)].map((seat) => seat.id),
    ["w", "a", "b", "c"],
  );
  assert.equal(online.killerFuseGame.seat(room, "w")?.watcher, true);
});

test("seats: a free slot is taken, an occupied one is swapped once both ask, and never during a game", () => {
  const room = lobby();
  fold(room, { a: [[online.SEAT, 4]] });
  assert.deepEqual(online.seated(room), ["", "b", "", "", "a", ""]);
  // Asking for another's slot records the wish; the other's answer swaps.
  fold(room, { a: [[online.SEAT, 1]] });
  assert.deepEqual(room.asks, { a: 1 });
  assert.deepEqual(online.view(room).asks, { a: 1 });
  fold(room, { b: [[online.SEAT, 4]] });
  assert.deepEqual(
    [online.seated(room), room.asks],
    [["", "a", "", "", "b", ""], {}],
  );
  // Asking for one's own slot withdraws a wish; a new wish replaces the old one.
  fold(room, { b: [[online.SEAT, 1]] });
  fold(room, { b: [[online.SEAT, 4]] });
  assert.deepEqual(room.asks, {});
  fold(room, { b: [[online.SEAT, 1]] });
  fold(room, { b: [[online.SEAT, 0]] });
  assert.deepEqual([online.seated(room)[0], room.asks], ["b", {}]);
  // A wish for a slot that empties, or of a member who leaves, is dropped.
  fold(room, { a: [[online.SEAT, 0]] });
  assert.deepEqual(room.asks, { a: 0 });
  fold(room, { b: [[online.SEAT, 5]] });
  assert.deepEqual(room.asks, {});
  fold(room, { b: [[online.SEAT, 1]] });
  fold(room, { a: [[LEAVE, "b"]] });
  assert.deepEqual([room.asks, room.seats.has("b")], [{}, false]);
  // Watchers, strangers and absent seats cannot ask; two asks in a tick apply in order.
  fold(room, { a: [[SPECTATOR, "join", "w", "Wim", 1], join("c", "Cy", 3)] });
  fold(room, { a: [[PRESENCE, "c", false, 1]] });
  fold(room, {
    w: [[online.SEAT, 2]],
    z: [[online.SEAT, 2]],
    c: [[online.SEAT, 2]],
  });
  assert.deepEqual(online.seated(room), ["", "a", "", "c", "", ""]);
  fold(room, {
    a: [
      [online.SEAT, 2],
      [online.SEAT, 0],
    ],
  });
  assert.equal(online.seated(room)[0], "a");
  // During a game seats are fixed, and a pending wish does not survive its start.
  fold(room, { a: [[PRESENCE, "c", true, 1]] });
  fold(room, { a: [[online.SEAT, 3]] });
  assert.deepEqual(room.asks, { a: 3 });
  fold(room, { a: [[ACTION, "start", "m1"]] });
  assert.deepEqual(room.asks, {});
  fold(room, { a: [[online.SEAT, 5]] });
  assert.equal(online.seated(room)[0], "a");
  // Between games they move again, and the next game's bots follow.
  finish(room, 0);
  fold(room, { a: [[online.SEAT, 5]] });
  run(room, online.BETWEEN_TICKS);
  assert.deepEqual(room.world!.humans, [
    false,
    false,
    false,
    true,
    false,
    true,
  ]);
});

test("a seat follows the stream generation it was seated with, current or retired", () => {
  const room = started();
  toPlay(room);
  const idle = copy(room);
  fold(idle);
  const entries = (tick: number): online.Entry[] => [
    [900, tick, online.PLAY, "m1", 1, INPUT_LEFT],
  ];
  const withStream = (stream: StreamEntries<online.Entry>) => {
    const next = copy(room);
    online.foldTick(next, "a", new Map([["b", stream]]));
    return online.hash(next);
  };
  const tick = room.tick + 1;
  // The seat is generation 1: a newer stream's entries are not its, the retired generation's are.
  assert.equal(
    withStream({ generation: 2, entries: entries(tick) }),
    online.hash(idle),
  );
  assert.notEqual(
    withStream({
      generation: 2,
      entries: [],
      retired: [{ generation: 1, entries: entries(tick) }],
    }),
    online.hash(idle),
  );
  assert.equal(
    withStream({
      generation: 2,
      entries: [],
      retired: [{ generation: 3, entries: entries(tick) }],
    }),
    online.hash(idle),
  );
});

test("the hash covers the room and the round, and leaves out only the tick's events", () => {
  const room = started();
  toPlay(room);
  fold(room);
  const base = online.hash(room);
  assert.match(base, /^[0-9a-f]{16}$/);
  const other = copy(room);
  other.events = [{ type: "berryRegrow" }];
  other.world!.events = [{ type: "berryRegrow" }];
  assert.equal(online.hash(other), base);
  for (const change of [
    (r: typeof room) => r.world!.units[3]!.x++,
    (r: typeof room) => r.world!.rng++,
    (r: typeof room) => r.score[0]!++,
    (r: typeof room) => (r.asks.b = 0),
    (r: typeof room) => (r.seats.get("b")!.name = "Bob"),
    (r: typeof room) =>
      (r.stats.a = { games: 0, gameWins: 0, kills: 1, deaths: 0, berries: 0 }),
  ]) {
    const changed = copy(room);
    change(changed);
    assert.notEqual(online.hash(changed), base);
  }
  assert.equal(
    online.hash(online.createRoom("m0", online.DEFAULT_SETTINGS)),
    online.hash(online.createRoom("m0", online.DEFAULT_SETTINGS)),
  );
});

test("the view is a copy in game time, seats in order, with every step's events of the tick", () => {
  const room = started();
  fold(room, { a: [[SPECTATOR, "join", "w", "Wim", 1]] });
  const lobbyView = online.view(
    online.createRoom("m0", online.DEFAULT_SETTINGS),
  );
  assert.deepEqual([lobbyView.world, lobbyView.crew.join("")], [null, ""]);
  toPlay(room);
  fold(room);
  room.events = [{ type: "respawn", slot: 2 }];
  const shown = online.view(room);
  assert.deepEqual(
    [shown.tick, shown.logTick, shown.stage, shown.round],
    [room.tick * online.STEPS_PER_TICK, room.tick, "running", 1],
  );
  assert.deepEqual(
    shown.seats.map((seat) => seat.id),
    ["w", "a", "b"],
  );
  assert.deepEqual(shown.crew, ["a", "b", "", "", "", ""]);
  assert.deepEqual(shown.world!.events, [{ type: "respawn", slot: 2 }]);
  assert.equal(shown.world!.units.length, online.CAPACITY);
  assert.equal(shown.world!.units[2]!.bot, true);
  // Nothing in a kept frame changes under the next fold.
  const kept = structuredClone(shown);
  decide(room, 1);
  const decided = online.view(room);
  run(room, 3);
  room.seats.get("a")!.name = "Changed";
  assert.deepEqual(shown, kept);
  assert.deepEqual(decided.world!.winner, { team: 1, kind: "military" });
  assert.notEqual(decided.world!.winner, room.world!.winner);
});
