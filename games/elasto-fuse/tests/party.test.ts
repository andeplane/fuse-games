import assert from "node:assert/strict";
import test from "node:test";
import { createPartyGame, type PartyGameMessage } from "fuse-ui/party-game";
import { partyResult, partySettings, tickParty } from "../src/app/party.js";
import {
  CLOSE_LAG,
  COUNTDOWN,
  RACE_GRACE,
  RACE_LIMIT,
  STEPS_PER_SECOND,
  STEPS_PER_TICK,
} from "../src/engine/index.js";
import { parseSettings, view } from "../src/online/game.js";
import { Mesh } from "./fixtures/mesh.js";
import { rideHome, run, started } from "./fixtures/room.js";

test("the Cup can seat first and unlock the assigned beginner track before starting", () => {
  const settings = partySettings("standard", true, 5);
  assert.deepEqual(parseSettings(settings), {
    level: 4,
    count: 1,
    order: "consecutive",
    display: true,
  });
  const mesh = new Mesh("host", settings);
  const devices = ["host", "guest", "screen"].map((id) => {
    const sent: PartyGameMessage[] = [];
    const party = createPartyGame(
      {
        attempt: "cup",
        code: "ROOM",
        token: "test",
        host: id === "host",
        display: id === "screen",
        displayPeerId: "screen",
        shared: true,
        pick: {
          gameId: "elasto-fuse",
          rounds: 5,
          minutes: 0,
          preset: "standard",
        },
        seats: [
          { id: "p1", peerId: "guest", name: "Ada", slot: 0 },
          { id: "p2", peerId: "host", name: "Bo", slot: 1 },
        ],
        round: 5,
      },
      (message) => sent.push(message),
    )!;
    return { id, runtime: mesh.join(id), party, sent };
  });
  mesh.run(3500, () => {
    for (const { id, runtime, party } of devices) {
      const frame = mesh.frames.get(id)!.at(-1);
      if (frame) tickParty(party, runtime, frame);
    }
  });
  for (const { runtime, sent } of devices) {
    assert.deepEqual(sent, [{ type: "fuse-party-running", attempt: "cup" }]);
    const room = runtime.roomState()!;
    assert.equal(room.world?.level, 4);
    assert.deepEqual(
      room.roster.map((rider) => rider.id),
      ["guest", "host"],
    );
  }
  assert.equal(partySettings("standard", false, 6).level, 0);
  const random = partySettings("random", false, 3);
  assert.equal(random.order, "random");
  assert.equal(random.level, 0);
});

test("a confirmed ride beats a non-finisher and excludes countdown and late-input wait", () => {
  const room = started(partySettings("standard", false, 1));
  assert.equal(partyResult(undefined), undefined);
  rideHome(room, "b");
  assert.equal(partyResult(view(room)), undefined);
  run(room, (RACE_GRACE + CLOSE_LAG) / STEPS_PER_TICK + 2);
  const finish = room.world!.riders[1]!.finish;
  assert.ok(finish > 0);
  assert.deepEqual(partyResult(view(room)), {
    elapsedMs: Math.round(((finish + RACE_GRACE) * 1000) / STEPS_PER_SECOND),
    places: [
      { id: "a", place: 2 },
      { id: "b", place: 1 },
    ],
  });
});

test("an unfinished track scores apples and leaves equal riders tied", () => {
  const room = started(partySettings("standard", false, 1));
  run(room, (COUNTDOWN + RACE_LIMIT + CLOSE_LAG) / STEPS_PER_TICK);
  const final = view(room);
  assert.deepEqual(partyResult(final), {
    elapsedMs: 300_000,
    places: [
      { id: "a", place: 1 },
      { id: "b", place: 1 },
    ],
  });
  const [a, b] = final.world!.riders;
  assert.deepEqual(
    partyResult({
      ...final,
      world: { ...final.world!, riders: [a!, { ...b!, apples: 1 }] },
    })?.places,
    [
      { id: "a", place: 2 },
      { id: "b", place: 1 },
    ],
  );
});
