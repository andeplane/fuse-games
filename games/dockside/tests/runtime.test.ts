import assert from "node:assert/strict";
import test from "node:test";
import type { RuntimeDependencies } from "fuse-netcode";
import { DocksideRuntime, heldBits } from "../src/app/runtime.js";
import { INPUT_MASK, KEY } from "../src/game/canal.js";

/** Drive the real solo room and its visibility handler on one deterministic clock. */
function pilot() {
  let now = 0,
    tokens = 0,
    hidden = false;
  let update: (() => void) | undefined;
  let changed: (() => void) | undefined;
  const dependencies: RuntimeDependencies = {
    now: () => now,
    hidden: () => hidden,
    token: () => `token-${tokens++}`,
    generation: () => 1,
    schedule(callback) {
      update = callback;
      return () => {
        update = undefined;
      };
    },
    onVisibilityChange(callback) {
      changed = callback;
      return () => {
        changed = undefined;
      };
    },
  };
  const runtime: DocksideRuntime = new DocksideRuntime(
    "SOLO",
    { display: true },
    {
      state() {
        runtime.flush();
      },
      event() {},
      status() {},
      ready() {},
    },
    { dependencies, humanName: "Ada" },
  );
  runtime.start();
  return {
    runtime,
    advance(ms: number) {
      for (const end = now + ms; now < end;) {
        now += 10;
        update?.();
      }
    },
    setHidden(value: boolean) {
      hidden = value;
      changed?.();
    },
  };
}

test("hiding a solo match releases the pilot before the clock pauses", (t) => {
  const { runtime, advance, setHidden } = pilot();
  t.after(() => runtime.stop());
  assert.equal(runtime.roomState()?.stage, "running");
  assert.equal(runtime.roomState()?.settings.display, false);
  assert.equal(heldBits(-1), INPUT_MASK);
  runtime.input(KEY.up | ~INPUT_MASK);
  advance(500);
  assert.equal(runtime.roomState()?.held.solo, KEY.up);
  setHidden(true);
  assert.equal(runtime.roomState()?.held.solo, undefined);
  const tick = runtime.roomState()!.tick;
  advance(500);
  assert.equal(runtime.roomState()?.tick, tick);
  setHidden(false);
  advance(500);
  assert.ok(runtime.roomState()!.tick > tick);
  assert.equal(runtime.roomState()?.held.solo, undefined);
});

test("held keys carry into the next match without driving the lobby", (t) => {
  const { runtime, advance } = pilot();
  t.after(() => runtime.stop());
  runtime.input(KEY.left);
  advance(500);
  const first = runtime.roomState()!.matchId;
  assert.equal(runtime.roomState()?.held.solo, KEY.left);
  assert.ok(runtime.command({ type: "action", action: "lobby" }));
  advance(500);
  assert.equal(runtime.roomState()?.stage, "lobby");
  assert.deepEqual(runtime.roomState()?.held, {});
  assert.ok(runtime.command({ type: "action", action: "start" }));
  advance(500);
  assert.equal(runtime.roomState()?.stage, "running");
  assert.notEqual(runtime.roomState()?.matchId, first);
  assert.equal(runtime.roomState()?.held.solo, KEY.left);
});
