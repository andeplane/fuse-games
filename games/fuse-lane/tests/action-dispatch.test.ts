import assert from "node:assert/strict";
import test from "node:test";
import { APPLY, GIG, JOBHUB, LAST_ACTION, act } from "../src/game/index.js";
import { started } from "./fixtures/lane.js";

test("a direct action ignores applications and unknown codes, then still accepts a local gig", () => {
  const room = started();
  const player = room.players.a!;
  player.inside = JOBHUB;
  const original = structuredClone(room);
  for (const code of [APPLY, 0, LAST_ACTION + 1]) {
    act(room, player, JOBHUB, code, 0, 0);
    assert.deepEqual(room, original);
  }
  act(room, player, JOBHUB, GIG, 0, 0);
  assert.ok(player.cash > original.players.a!.cash);
  assert.ok(player.time > original.players.a!.time);
});
