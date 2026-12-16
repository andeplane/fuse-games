import test from "node:test";
import assert from "node:assert/strict";
import { createArena } from "../src/engine/arena.js";
import { BOT_LEVELS_ORDER, isBotLevel } from "../src/engine/bot-mind.js";
import { padKind, padList } from "../src/engine/power-ups.js";
import { retune } from "../src/engine/step.js";
import {
  CLASSIC_TUNING,
  DEFAULT_TUNING,
  createWorld,
} from "../src/engine/world.js";

test("retuning keeps the clock and starts the new course without the previous controls", () => {
  const before = createWorld(CLASSIC_TUNING);
  before.tick = 37;
  before.input.fire = true;
  const after = retune(before, DEFAULT_TUNING);
  assert.deepEqual(after, {
    ...createWorld(DEFAULT_TUNING),
    tick: before.tick,
  });
  assert.equal(before.input.fire, true);
  assert.equal(before.tuning.map, CLASSIC_TUNING.map);
  assert.notStrictEqual(after.tuning, DEFAULT_TUNING);
});

test("pad previews match the live draw on every cycle and vanish with power-ups off", () => {
  const arena = createArena(DEFAULT_TUNING);
  assert.ok(arena.pads.length > 0);
  for (const [index, pad] of arena.pads.entries()) {
    for (const cycle of [0, 1, 2]) {
      pad.cycle = cycle;
      const shown = padList(arena)[index]!;
      assert.ok(shown.ready);
      assert.equal(padKind(arena, index), shown.kind);
      assert.equal(pad.cycle, cycle);
    }
  }
  const classic = createArena(CLASSIC_TUNING);
  assert.equal(padKind(classic, 0), undefined);
  assert.deepEqual(padList(classic), []);
});

test("bot levels accept only the published choices without coercion", () => {
  assert.deepEqual(BOT_LEVELS_ORDER, ["easy", "normal", "hard"]);
  assert.ok(BOT_LEVELS_ORDER.every(isBotLevel));
  for (const value of [
    "Hard",
    "normal ",
    "",
    null,
    undefined,
    false,
    0,
    ["easy"],
    { toString: () => "easy" },
  ])
    assert.equal(isBotLevel(value), false);
});
