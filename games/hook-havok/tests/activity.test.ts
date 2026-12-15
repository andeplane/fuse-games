import test from "node:test";
import assert from "node:assert/strict";
import {
  JOIN,
  ACTION,
  PRESENCE,
  World,
  type StreamEntries,
} from "fuse-netcode";
import {
  createRoom,
  foldTick,
  encode,
  decode,
  hash,
  hookGame,
  type Entry,
  type Room,
} from "../src/online/game.js";
import { CLASSIC_TUNING } from "../src/engine/world.js";
import { ROUND_TICKS } from "../src/engine/contest.js";
import { hookRegistration } from "../src/platform.js";
import {
  keeperName,
  missingKeeper,
  partyResult,
  partySettings,
} from "../src/app/party.js";

function fold(room: Room, entries: Entry[] = []) {
  const streams = new Map<string, StreamEntries<Entry>>();
  streams.set("a", { generation: 1, entries });
  foldTick(room, "a", streams);
}
function started(rules: "score" | "free") {
  const room = createRoom("lobby", { ...CLASSIC_TUNING, rules });
  fold(room, [
    [1, 1, JOIN, "a", "Ada", 0, "keeper", 1],
    [2, 1, JOIN, "b", "Bo", 1, "keeper", 1],
  ]);
  fold(room, [[3, 2, ACTION, "start", "match"]]);
  return room;
}
test("Cup keeper names fit the native log without splitting a character", () => {
  for (const [name, expected] of [
    ["Ada", "Ada"],
    ["🍄".repeat(13), "🍄".repeat(12)],
    ["A" + "🍄".repeat(12), "A" + "🍄".repeat(11)],
    ["A" + "🍄".repeat(11) + " Bo", "A" + "🍄".repeat(11)],
  ] as const) {
    const seat = keeperName(name);
    assert.equal(seat, expected);
    assert.equal(hookGame.seating.seatName(seat), seat);
  }
});

test("the Cup detects a missed start only after the Hook Score roster freezes", () => {
  const seats = ["a", "b", "c"].map((peerId) => ({ peerId }));
  assert.equal(missingKeeper(undefined, seats), false);
  for (const missedStart of [false, true]) {
    const room = createRoom("lobby", partySettings("standard"));
    fold(room, [
      [1, 1, JOIN, "a", "Ada", 0, "keeper", 1],
      [2, 1, JOIN, "b", "Bo", 1, "keeper", 1],
      [3, 1, JOIN, "c", "Cy", 2, "keeper", 1],
    ]);
    fold(room, [[4, 2, ACTION, "start", "match"]]);
    if (missedStart) fold(room, [[5, 3, PRESENCE, "c", false, 1]]);
    assert.equal(room.simulation.contest.phase, "countdown");
    assert.equal(missingKeeper(hookGame.view(room), seats), false);
    for (let i = 0; i < 60; i++) fold(room);
    assert.equal(room.simulation.contest.phase, "active");
    assert.equal(missingKeeper(hookGame.view(room), seats), missedStart);
    if (!missedStart) {
      fold(room, [[5, room.tick + 1, PRESENCE, "c", false, 1]]);
      assert.equal(missingKeeper(hookGame.view(room), seats), false);
    }
  }
});

test("the Cup starts Hook Score with the assigned map and excludes countdown ticks", () => {
  assert.equal(partySettings("spire").map, "spire");
  assert.equal(partySettings("belfry").map, "belfry");
  const room = createRoom("lobby", partySettings("standard"));
  assert.equal(room.settings.map, "crossroads");
  assert.equal(room.settings.rules, "score");
  fold(room, [
    [1, 1, JOIN, "a", "Ada", 0, "keeper", 1],
    [2, 1, JOIN, "b", "Bo", 1, "keeper", 1],
  ]);
  fold(room, [[3, 2, ACTION, "start", "match"]]);
  assert.equal(partyResult(hookGame.view(room)), undefined);
  for (let tick = 0; tick < 1260; tick++) fold(room);
  assert.deepEqual(partyResult(hookGame.view(room)), {
    elapsedMs: 60000,
    places: [
      { id: "a", place: 1 },
      { id: "b", place: 1 },
    ],
  });
});

test("only competitive contests create frozen score history, including negative points", () => {
  const free = started("free");
  for (let i = 0; i < 65; i++) fold(free);
  assert.deepEqual(free.history, []);
  const room = started("score");
  while (room.simulation.contest.phase !== "active") fold(room);
  while (room.simulation.contest.elapsed < ROUND_TICKS - 3) fold(room);
  room.simulation.contest.entries[0]!.score = -2;
  room.simulation.contest.entries[1]!.score = 3;
  fold(room);
  assert.equal(room.history.length, 1);
  const result = structuredClone(room.history[0]!.result);
  assert.equal(result.matchId, "match:1");
  assert.equal(result.players[0]!.points, -2);
  assert.equal(hookRegistration.activityPlayer(result.players[0]!).score, -2);
  room.seats.get("a")!.name = "Changed";
  fold(room);
  assert.deepEqual(room.history[0]!.result, result);
  const restored = decode(encode(room), room.tick)!;
  assert.ok(restored);
  assert.equal(hash(restored), hash(room));
  const corrupt = encode(room);
  corrupt[6] = [
    {
      tick: room.tick,
      result: { ...result, players: [result.players[0], result.players[0]] },
    },
  ];
  assert.equal(decode(corrupt, room.tick), undefined);
  assert.equal(hookRegistration.ratesRounds, false);
  assert.equal(
    hookRegistration.parseStats({ ...result.players[0], points: Infinity }, 1),
    undefined,
  );
  assert.notEqual(
    restored.tick % 4,
    0,
    "completion/recap lies between materialized snapshots",
  );
  const world = new World(hookGame, restored, "a", "a"),
    next = restored.tick + 1;
  const stream = world.stream("a", 1);
  stream.append(next, [ACTION, "lobby", "next-lobby"]);
  stream.append(next + 1, [ACTION, "start", "next-match"]);
  stream.through = next + 100;
  world.stream("b", 1).through = next + 100;
  world.advance(next + 48);
  const confirmed = world.confirmedFrame()!;
  assert.equal(confirmed.matchId, "next-match");
  assert.deepEqual(confirmed.history[0]!.result, result);
  assert.ok(confirmed.history[0]!.tick <= confirmed.logTick);
});
