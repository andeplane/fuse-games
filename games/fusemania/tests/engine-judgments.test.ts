import test from "node:test";
import assert from "node:assert/strict";
import {
  BOO,
  DROPPED,
  GOOD,
  GREAT,
  HELD,
  LATE_MS,
  MARVELOUS,
  MISS,
  PERFECT,
  POINTS,
  RELEASE,
  TICK_MS,
  NO_JUDGMENT,
  toView,
  wasHit,
} from "../src/engine/index.js";
import { beatMs } from "./fixtures/songs.js";
import { library, HARD, world, run, tapAt } from "./fixtures/engine.js";

test("a press is judged by how far it is from the note, whatever tick logged it", () => {
  const cases: [number, number][] = [
    [0, MARVELOUS],
    [22, MARVELOUS],
    [-23, PERFECT],
    [45, PERFECT],
    [-90, GREAT],
    [135, GOOD],
    [-180, BOO],
  ];
  for (const [off, judgment] of cases) {
    const state = world();
    run(state, beatMs(4) + 400, tapAt({ column: 0, ms: beatMs(4) + off }));
    const player = state.players[0]!;
    assert.equal(player.counts[judgment], 1, `off ${off}`);
    assert.equal(player.score, POINTS[judgment]);
    assert.equal(player.judgedOff, off);
    assert.ok(wasHit(player.hits, 0));
  }
});

test("a note nobody pressed is a miss once the room's clock is past its window", () => {
  const state = world();
  // The window closes 180 ms after the note; the room waits `LATE_MS` more for a press still on its way.
  run(state, beatMs(4) + 150 + LATE_MS);
  assert.equal(state.players[0]!.counts[MISS], 0);
  run(state, beatMs(4) + 150 + LATE_MS + TICK_MS);
  assert.equal(state.players[0]!.counts[MISS], 1);
  assert.equal(state.players[0]!.next[0], 1);
  assert.ok(!wasHit(state.players[0]!.hits, 0));
  // A press too early, or in the wrong column, judges nothing.
  const stray = world();
  run(stray, beatMs(4) - 200, [
    ...tapAt({ column: 0, ms: beatMs(4) - 250 }),
    ...tapAt({ column: 2, ms: beatMs(4) - 250 }),
  ]);
  assert.equal(stray.players[0]!.next[0], 0);
  assert.equal(stray.players[0]!.judged, -1);
});

test("a combo runs through Great and breaks on Good, on Boo and on a miss", () => {
  for (const [off, judgment] of [
    [130, GOOD],
    [-170, BOO],
  ] as const) {
    const state = world();
    run(state, beatMs(8), [
      ...tapAt({ column: 0, ms: beatMs(4) }),
      ...tapAt({ column: 1, ms: beatMs(5) + 80 }),
      ...tapAt({ column: 2, ms: beatMs(6) + off }),
      ...tapAt({ column: 3, ms: beatMs(7) }),
    ]);
    const player = state.players[0]!;
    assert.equal(player.counts[judgment], 1);
    assert.equal(player.best, 2);
    assert.equal(player.combo, 1);
    run(state, beatMs(10));
    assert.equal(state.players[0]!.combo, 0);
  }
});

test("a combo remembers the worst judgment in it until it breaks", () => {
  const state = world();
  const player = state.players[0]!;
  assert.equal(player.worst, NO_JUDGMENT);
  run(state, beatMs(4) + 400, tapAt({ column: 0, ms: beatMs(4) }));
  assert.equal(player.worst, MARVELOUS);
  run(state, beatMs(5) + 400, tapAt({ column: 1, ms: beatMs(5) + 80 }));
  assert.equal(player.worst, GREAT);
  // A better step does not take the Great back.
  run(state, beatMs(6) + 400, tapAt({ column: 2, ms: beatMs(6) + 30 }));
  assert.equal(player.combo, 3);
  assert.equal(player.worst, GREAT);
  assert.equal(toView(library, state).players[0]!.worst, GREAT);
  // A Good breaks it, and the next combo starts clean.
  run(state, beatMs(7) + 400, tapAt({ column: 3, ms: beatMs(7) + 130 }));
  assert.equal(player.combo, 0);
  assert.equal(player.worst, NO_JUDGMENT);
  run(state, beatMs(8) + 400, tapAt({ column: 0, ms: beatMs(8) + 30 }));
  assert.equal(player.worst, PERFECT);
  // So does a miss.
  run(state, beatMs(11));
  assert.equal(player.combo, 0);
  assert.equal(player.worst, NO_JUDGMENT);
});

test("a hold is kept to its tail, may be caught again quickly, and is dropped when let go", () => {
  const head = beatMs(6),
    tail = beatMs(8);
  const kept = world([HARD]);
  run(kept, tail + 400, [
    { slot: 0, code: 1, ms: head },
    { slot: 0, code: 1 + RELEASE, ms: tail - 100 },
  ]);
  assert.equal(kept.players[0]!.counts[HELD], 1);
  const caught = world([HARD]);
  run(caught, tail + 400, [
    { slot: 0, code: 1, ms: head },
    { slot: 0, code: 1 + RELEASE, ms: head + 300 },
    { slot: 0, code: 1, ms: head + 500 },
    { slot: 0, code: 1 + RELEASE, ms: tail + 10 },
  ]);
  assert.equal(caught.players[0]!.counts[HELD], 1);
  assert.equal(caught.players[0]!.counts[DROPPED], 0);
  const dropped = world([HARD]);
  run(dropped, tail + 400, [
    { slot: 0, code: 1, ms: head },
    { slot: 0, code: 1 + RELEASE, ms: head + 300 },
    { slot: 0, code: 1, ms: head + 700 },
  ]);
  assert.equal(dropped.players[0]!.counts[DROPPED], 1);
  // The head stays judged; the hold is drawn as missed.
  assert.equal(dropped.players[0]!.counts[MARVELOUS], 1);
  assert.ok(!wasHit(dropped.players[0]!.hits, 2));
  // A head never pressed is a miss and a dropped hold.
  const never = world([HARD]);
  run(never, tail + 400);
  assert.equal(never.players[0]!.counts[DROPPED], 1);
});
