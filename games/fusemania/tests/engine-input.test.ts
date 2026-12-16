import test from "node:test";
import assert from "node:assert/strict";
import {
  DROPPED,
  HELD,
  LATE_MS,
  MARVELOUS,
  MINED,
  MISS,
  RELEASE,
  TICK_MS,
  cloneWorld,
  forecast,
  stepWorld,
  type Input,
  type Pending,
} from "../src/engine/index.js";
import { beatMs } from "./fixtures/songs.js";
import { library, HARD, world, run, tapAt } from "./fixtures/engine.js";

test("a roll needs tapping and a mine goes off under a press or a held key", () => {
  const head = beatMs(9),
    tail = beatMs(12);
  const rolled = world([HARD]);
  const taps: Input[] = [];
  for (let at = head; at < tail; at += 300)
    taps.push(...tapAt({ column: 2, ms: at }));
  run(rolled, tail + 800, taps);
  assert.equal(rolled.players[0]!.counts[HELD], 1);
  const lazy = world([HARD]);
  run(lazy, tail + 800, tapAt({ column: 2, ms: head }));
  // The hold before it was never pressed, and the roll ran out of taps.
  assert.equal(lazy.players[0]!.counts[DROPPED], 2);
  const mine = beatMs(13);
  const pressed = world([HARD]);
  run(pressed, mine + 600, tapAt({ column: 0, ms: mine + 30 }));
  assert.equal(pressed.players[0]!.counts[MINED], 1);
  const held = world([HARD]);
  run(held, mine + 600, [
    { slot: 0, code: 0, ms: mine - 300 },
    { slot: 0, code: RELEASE, ms: mine + 200 },
  ]);
  assert.equal(held.players[0]!.counts[MINED], 1);
  const dodged = world([HARD]);
  run(dodged, mine + 600, tapAt({ column: 0, ms: mine - 300 }));
  assert.equal(dodged.players[0]!.counts[MINED], 0);
  assert.equal(dodged.players[0]!.mine[0], 1);
});

test("a timestamp is held within its tick's bounds and never goes back", () => {
  // Logged a second late: judged as late as the tick allows, which is far outside the window.
  const late = world();
  run(late, beatMs(4) + 950);
  stepWorld(library, late, [{ slot: 0, code: 0, ms: beatMs(4) }]);
  assert.equal(late.players[0]!.counts[MARVELOUS], 0);
  assert.equal(late.players[0]!.last, late.ms - TICK_MS - LATE_MS);
  stepWorld(library, late, [{ slot: 0, code: RELEASE, ms: -5000 }]);
  assert.ok(late.players[0]!.last >= late.ms - TICK_MS - LATE_MS);
});

test("the forecast shows a press at once and the fold agrees with it", () => {
  const state = world([HARD]);
  run(state, beatMs(4) - 100);
  const now = beatMs(4) + 10;
  const pending: Pending[] = [
    { code: 0, ms: beatMs(4) + 5, at: state.ms + 2 * TICK_MS },
    { code: 3, ms: beatMs(4) - 15, at: state.ms + 2 * TICK_MS },
  ];
  const before = cloneWorld(state);
  const seen = forecast(library, state, 0, pending, now);
  assert.deepEqual(state, before, "the forecast leaves the room alone");
  assert.equal(seen.players[0]!.counts[MARVELOUS], 2);
  assert.equal(seen.players[0]!.combo, 2);
  // The room folds the same entries on their tick and reaches the same judgments.
  stepWorld(library, state, []);
  stepWorld(library, state, [
    { slot: 0, code: 0, ms: beatMs(4) + 5 },
    { slot: 0, code: 3, ms: beatMs(4) - 15 },
  ]);
  assert.deepEqual(state.players[0]!.counts, seen.players[0]!.counts);
  assert.equal(state.players[0]!.score, seen.players[0]!.score);
  // A miss shows as soon as the rider's own clock is past the window, not `LATE_MS` later.
  const idle = forecast(library, state, 0, [], beatMs(6) + 181);
  assert.equal(idle.players[0]!.counts[MISS], 1);
  assert.equal(state.players[0]!.counts[MISS], 0);
});
