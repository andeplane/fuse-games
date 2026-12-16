import test from "node:test";
import assert from "node:assert/strict";
import {
  BATTLE_MODE,
  DROPPED,
  DRUNK,
  GOOD,
  GREAT,
  HELD,
  PERFECT,
  SCORE_MODE,
  cloneWorld,
  decodeWorld,
  encodeWorld,
  ranking,
  stepWorld,
  toView,
} from "../src/engine/index.js";
import { beatMs } from "./fixtures/songs.js";
import { library, EASY, HARD, world, run, tapAt } from "./fixtures/engine.js";

test("the leader is the best rating for its chart, and the match ends with the song", () => {
  const state = world([EASY, HARD], SCORE_MODE, [false, true]);
  assert.deepEqual(ranking(library, state), [0, 1]);
  run(state, beatMs(8));
  assert.deepEqual(ranking(library, state), [1, 0]);
  const view = toView(library, state);
  assert.equal(view.players[1]!.place, 1);
  assert.ok(view.players[1]!.rating > 0);
  run(state, 10_000_000);
  assert.equal(state.phase, "over");
  assert.ok(state.ms >= state.endMs);
  const settled = state.players[1]!;
  const steps = library.steps("grid", HARD)!;
  assert.equal(
    settled.counts.slice(0, 6).reduce((sum, count) => sum + count, 0),
    steps.steps,
  );
  assert.equal(settled.counts[HELD]! + settled.counts[DROPPED]!, steps.holds);
  const frozen = cloneWorld(state);
  stepWorld(library, state, [{ slot: 0, code: 0, ms: state.ms }]);
  assert.deepEqual(state, frozen);
});

test("a checkpoint round-trips mid-match and a damaged one is refused whole", () => {
  const state = world([EASY, HARD], BATTLE_MODE, [false, true]);
  run(state, beatMs(20), [
    ...tapAt({ column: 0, ms: beatMs(4) }),
    ...tapAt({ column: 1, ms: beatMs(5) + 50 }),
    { slot: 0, code: 2, ms: beatMs(6) },
  ]);
  const fields = encodeWorld(state);
  const wire = JSON.parse(JSON.stringify(fields)) as unknown[];
  assert.deepEqual(decodeWorld(library, wire), state);
  const damage = (change: (copy: unknown[][]) => void) => {
    const copy = JSON.parse(JSON.stringify(fields)) as unknown[][];
    change(copy);
    return decodeWorld(library, copy);
  };
  const player = (copy: unknown[][]) => (copy[6] as unknown[][])[0]!;
  assert.equal(
    damage((copy) => (copy[0] = "nope" as never)),
    undefined,
  );
  assert.equal(
    damage((copy) => (copy[1] = 7 as never)),
    undefined,
  );
  assert.equal(
    damage((copy) => (copy[3] = 12.5 as never)),
    undefined,
  );
  assert.equal(
    damage((copy) => (copy[4] = 1 as never)),
    undefined,
  );
  assert.equal(
    damage((copy) => (copy[5] = true as never)),
    undefined,
  );
  assert.equal(
    damage((copy) => (player(copy)[2] = 9)),
    undefined,
  );
  assert.equal(
    damage((copy) => ((player(copy)[3] as number[])[0] = 999)),
    undefined,
  );
  assert.equal(
    damage((copy) => ((player(copy)[5] as number[])[0] = 1)),
    undefined,
  );
  assert.equal(
    damage((copy) => (player(copy)[9] = -1)),
    undefined,
  );
  assert.equal(
    damage((copy) => (player(copy)[10] = 99_999)),
    undefined,
  );
  // The combo's worst judgment: none when there is no combo, one that keeps a combo while there is one.
  assert.equal(player(fields as unknown[][])[10], 0);
  for (const worst of [PERFECT, GOOD, 1.5, null])
    assert.equal(
      damage((copy) => (player(copy)[11] = worst)),
      undefined,
    );
  assert.equal(
    damage((copy) => (player(copy)[10] = 1)),
    undefined,
  );
  assert.ok(
    damage((copy) => {
      player(copy)[10] = 1;
      player(copy)[11] = GREAT;
    }),
  );
  assert.equal(
    damage((copy) => (player(copy)[14] as number[]).push(0)),
    undefined,
  );
  assert.equal(
    damage((copy) => (player(copy)[18] = 99)),
    undefined,
  );
  assert.equal(
    damage((copy) => (player(copy)[20] = [[DRUNK, 10, 5, 0]])),
    undefined,
  );
  assert.equal(
    damage((copy) => (copy[6] as unknown[]).push(player(copy))),
    undefined,
  );
  assert.equal(decodeWorld(library, [...wire, 1]), undefined);
  assert.equal(decodeWorld(library, null), undefined);
});
