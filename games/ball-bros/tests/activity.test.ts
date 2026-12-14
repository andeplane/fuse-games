import test from "node:test";
import assert from "node:assert/strict";
import { createArena, COUNTDOWN, BALL_SPEED } from "../src/engine/state.js";
import { activityResult } from "../src/online/activity.js";
import { partyResult, partySettings } from "../src/app/party.js";
import {
  ballGame,
  createRoom,
  DEFAULT_SETTINGS,
  foldTick,
  encodeRoom,
  decodeRoom,
} from "../src/online/game.js";
import { ballBrosRegistration } from "../src/platform.js";
import { ACTION, World } from "fuse-netcode";

test("the Cup applies its arena and scores all surviving cores equally at timeout", () => {
  assert.equal(partySettings("classic", false).mapId, "classic");
  assert.equal(partySettings("ricochet", false).mapId, "ricochet");
  const room = createRoom("match", partySettings("standard", true));
  assert.deepEqual(room.settings, { display: true, mapId: "crossfire" });
  const players = ["a", "b", "c"].map((id, slot) => ({
    id,
    slot,
    name: id,
    bot: false,
  }));
  room.stage = "running";
  room.arena = createArena(players, room.settings.mapId);
  assert.equal(partyResult(ballGame.view(room)), undefined);
  room.arena.tick = COUNTDOWN + 2400;
  room.arena.bases[1]!.alive = false;
  room.arena.phase = room.stage = "over";
  room.finishers = players.map(({ id }) => id);
  assert.deepEqual(partyResult(ballGame.view(room)), {
    elapsedMs: 120000,
    places: [
      { id: "a", place: 1 },
      { id: "b", place: 3 },
      { id: "c", place: 1 },
    ],
  });
});

test("completed arena freezes deciding finishers, names and stats through checkpoint and later seat changes", () => {
  const room = createRoom("match", DEFAULT_SETTINGS);
  const players = ["a", "b"].map((id, slot) => ({
    id,
    slot,
    name: id === "a" ? "Ada" : "Bo",
    bot: false,
    connected: true,
    generation: 1,
    avatarId: "fox",
  }));
  for (const player of players) room.seats.set(player.id, player);
  room.stage = "running";
  room.arena = createArena(players);
  assert.equal(activityResult(ballGame.view(room)), undefined);
  for (let i = 0; i < COUNTDOWN; i++) foldTick(room, "a", new Map());
  room.arena.bases[1]!.alive = false;
  for (const block of room.arena.bases[1]!.blocks) block.alive = false;
  for (const ball of room.arena.balls) {
    ball.owner = null;
    ball.held = null;
    ball.vx = BALL_SPEED;
    ball.vy = 0;
  }
  room.arena.bases[0]!.saves = 9;
  foldTick(room, "a", new Map());
  const first = activityResult(ballGame.view(room))!;
  assert.deepEqual(first.finishers, ["a", "b"]);
  assert.equal(first.winnerId, "a");
  assert.equal(first.players[0]!.saves, 9);
  room.seats.get("a")!.name = "Changed";
  room.seats.get("b")!.connected = false;
  foldTick(room, "a", new Map());
  assert.deepEqual(activityResult(ballGame.view(room)), first);
  const restored = decodeRoom(encodeRoom(room), room.tick)!;
  assert.deepEqual(activityResult(ballGame.view(restored)), first);
  const corrupt = encodeRoom(room);
  corrupt[5] = ["a", "a"];
  assert.equal(decodeRoom(corrupt, room.tick), undefined);
  assert.equal(ballBrosRegistration.ratesRounds, false);
  assert.deepEqual(
    ballBrosRegistration.parseStats(first.players[0], 1),
    first.players[0],
  );
  assert.equal(
    ballBrosRegistration.parseStats({ ...first.players[0], unknown: 1 }, 1),
    undefined,
  );
  // Completion was tick 61, between stride-4 snapshots. A rematch at 63 must not erase its proof.
  restored.seats.get("b")!.connected = true;
  const world = new World(ballGame, restored, "a", "a");
  const next = restored.tick + 1;
  world.stream("a", 1).append(next, [ACTION, "rematch", "next"]);
  world.stream("a", 1).through = next + 100;
  world.stream("b", 1).through = next + 100;
  world.advance(next + 48);
  const confirmed = world.confirmedFrame()!;
  assert.notEqual(confirmed.matchId, first.matchId);
  assert.deepEqual(
    confirmed.history.map((receipt) => receipt.result.matchId),
    ["match", "match"],
  );
  assert.ok(
    confirmed.history.every((receipt) => receipt.tick <= confirmed.logTick),
  );
});
