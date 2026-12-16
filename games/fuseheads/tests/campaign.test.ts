import assert from "node:assert/strict";
import test from "node:test";
import {
  BETWEEN_TICKS,
  clockAt,
  saveAfterRuler,
  type FuseheadsRoom,
} from "../src/game/index.js";
import { fold, started } from "./fixtures/fuseheads.js";

function clearLevel(room: FuseheadsRoom, round: number) {
  assert.equal(room.stage, "running");
  assert.equal(room.round, round);
  const world = room.world;
  assert.ok(world);
  world.players[0]!.score += 300;
  world.players[1]!.score += 500;
  assert.equal(saveAfterRuler(room), undefined);
  world.outcome = "cleared";
  assert.deepEqual(fold(room), [{ type: "level-ended", round, cleared: true }]);
  assert.equal(room.stage, "between");
  assert.equal(room.receipts.length, round);
  const receipt = room.receipts.at(-1)!;
  assert.equal(receipt.tick, clockAt(room.tick));
  assert.equal(receipt.result.matchId, `expedition:level:${round}`);
  assert.deepEqual(
    receipt.result.players.map((p) => p.matchScoreUnits),
    [300, 500],
  );
  return world;
}

function checkSave(
  room: FuseheadsRoom,
  round: number,
  world: NonNullable<FuseheadsRoom["world"]>,
) {
  const save = saveAfterRuler(room);
  if (round < 6) assert.equal(save, undefined);
  else {
    assert.ok(save);
    assert.equal(save.nextLevel, 7);
    assert.deepEqual(
      save.players.map((p) => p.score),
      [1800, 3000],
    );
    assert.equal(save.rng, world.rng);
    assert.equal(save.tnt, world.tnt);
    save.players[0]!.score = 0;
    assert.equal(world.players[0]!.score, 1800);
  }
}

test("only a cleared ruler level produces a save, and its progress carries into the next round", () => {
  const room = started();
  for (let round = 1; round <= 6; round++) {
    const world = clearLevel(room, round);
    checkSave(room, round, world);
    for (let i = 1; i < BETWEEN_TICKS; i++) fold(room);
    assert.equal(room.round, round);
    fold(room);
  }
  assert.equal(room.round, 7);
  assert.equal(saveAfterRuler(room), undefined);
  assert.deepEqual(
    room.world?.players.map((p) => p.score),
    [1800, 3000],
  );
});

test("a lost level records the result once and never schedules another round", () => {
  const room = started();
  room.world!.outcome = "lost";
  assert.deepEqual(fold(room), [
    { type: "level-ended", round: 1, cleared: false },
  ]);
  for (let i = 0; i <= BETWEEN_TICKS; i++) fold(room);
  assert.equal(room.stage, "over");
  assert.equal(room.receipts.length, 1);
  assert.deepEqual(
    room.receipts[0]!.result.players.map((p) => p.roundWins),
    [0, 0],
  );
  assert.equal(room.resumeAt, 0);
  assert.equal(saveAfterRuler(room), undefined);
});
