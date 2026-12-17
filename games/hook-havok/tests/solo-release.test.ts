import test from "node:test";
import assert from "node:assert/strict";
import { CLASSIC_TUNING, NEUTRAL } from "../src/engine/world.js";
import { TestRuntime } from "./fixtures/mesh.js";

function startSolo() {
  let now = 0,
    hidden = false,
    nextToken = 0;
  const listeners: { loop?: () => void; visibility?: () => void } = {};
  const runtime = new TestRuntime(
    "HOOK",
    { ...CLASSIC_TUNING, bomb: "fuse", map: "crossroads" },
    { ready() {}, state() {}, event() {}, status() {} },
    {
      dependencies: {
        now: () => now,
        hidden: () => hidden,
        token: () => "token-" + nextToken++,
        generation: () => 1,
        schedule(loop) {
          listeners.loop = loop;
          return () => {
            delete listeners.loop;
          };
        },
        onVisibilityChange(change) {
          listeners.visibility = change;
          return () => {
            delete listeners.visibility;
          };
        },
      },
    },
  );
  runtime.start();
  return {
    runtime,
    listeners,
    advance() {
      now += 100;
      listeners.loop!();
    },
    hide(value: boolean) {
      hidden = value;
      listeners.visibility!();
    },
  };
}

test("hiding a solo tab drops a charge without throwing and preserves the player's aim", () => {
  const { runtime, listeners, advance, hide } = startSolo();
  const keeper = () => runtime.state()!.simulation.keepers[0]!;
  const aim = { aimX: 310, aimY: 782 };
  try {
    advance();
    assert.notEqual(
      runtime.input({ ...NEUTRAL, ...aim, bomb: true }),
      undefined,
    );
    advance();
    assert.ok(keeper().world.charge > 0);
    hide(true);
    assert.deepEqual(runtime.lead()!.held, {
      ...NEUTRAL,
      ...aim,
      cancelBomb: true,
    });
    assert.equal(keeper().world.charge, 0);
    assert.equal(keeper().bomb.thrown, 0);
    const frozen = runtime.metrics().tick;
    advance();
    assert.equal(runtime.metrics().tick, frozen);
    hide(false);
    advance();
    assert.ok(runtime.metrics().tick > frozen);
    assert.equal(keeper().bomb.thrown, 0);
    assert.notEqual(
      runtime.input({ ...NEUTRAL, ...aim, bomb: true }),
      undefined,
    );
    advance();
    assert.ok(keeper().world.charge > 0);
    assert.notEqual(runtime.input({ ...NEUTRAL, ...aim }), undefined);
    advance();
    assert.equal(keeper().bomb.thrown, 1);
  } finally {
    runtime.stop();
  }
  assert.deepEqual(listeners, {});
});
