import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIONS,
  COLUMN_ACTIONS,
  DEFAULT_PREFS,
  MAX_KEYS,
  MAX_AUDIO_MS,
  MAX_OFFSET_MS,
  MAX_SPEED,
  MAX_VISUAL_MS,
  MIN_SPEED,
  defaultPrefs,
  parsePrefs,
} from "../src/app/prefs.js";
import { allKeys, custom } from "./fixtures/prefs.js";

// ---- the defaults ----

test("the defaults are WASD, IJKL and the arrow keys, with Space for the power-up", () => {
  const prefs = defaultPrefs();
  assert.deepEqual(prefs.keys, {
    left: ["KeyA", "KeyJ", "ArrowLeft"],
    down: ["KeyS", "KeyK", "ArrowDown"],
    up: ["KeyW", "KeyI", "ArrowUp"],
    right: ["KeyD", "KeyL", "ArrowRight"],
    item: ["Space"],
  });
  assert.deepEqual(
    [prefs.speed, prefs.down, prefs.offsetMs, prefs.visualMs],
    [1.5, false, 0, 0],
  );
  assert.equal(new Set(allKeys(prefs)).size, allKeys(prefs).length);
  assert.deepEqual(COLUMN_ACTIONS, ["left", "down", "up", "right"]);
  assert.ok(ACTIONS.every((action) => prefs.keys[action].length <= MAX_KEYS));
});

test("every call for the defaults gets a copy of its own", () => {
  const first = defaultPrefs();
  first.keys.left.push("KeyZ");
  first.keys.item.length = 0;
  first.speed = 4;
  assert.deepEqual(defaultPrefs().keys.left, ["KeyA", "KeyJ", "ArrowLeft"]);
  assert.deepEqual(defaultPrefs().keys.item, ["Space"]);
  assert.equal(defaultPrefs().speed, 1.5);
  assert.deepEqual(DEFAULT_PREFS.keys.left, ["KeyA", "KeyJ", "ArrowLeft"]);
  assert.notEqual(defaultPrefs().keys, defaultPrefs().keys);
});

// ---- parsing ----

test("anything that is not preferences parses as the defaults", () => {
  for (const garbage of [
    undefined,
    null,
    0,
    7,
    "",
    "prefs",
    true,
    [],
    [1, 2, 3],
    {},
    () => 1,
    { keys: null },
    { keys: "KeyA" },
    { keys: [] },
    { keys: { left: "KeyA" } },
    { speed: "fast", down: "yes", offsetMs: null, visualMs: {} },
  ])
    assert.deepEqual(parsePrefs(garbage), defaultPrefs(), String(garbage));
});

test("a stored layout that is valid is kept as it is", () => {
  const stored = custom();
  const parsed = parsePrefs(JSON.parse(JSON.stringify(stored)));
  assert.deepEqual(parsed, stored);
  // And what it returns shares nothing with what it was given.
  const again = parsePrefs(stored);
  assert.deepEqual(again, stored);
  assert.notEqual(again, stored);
  assert.notEqual(again.keys.left, stored.keys.left);
});

test("each field is kept when valid and defaulted when not", () => {
  assert.deepEqual(
    parsePrefs({ speed: 3, down: true, offsetMs: "12", visualMs: [] }),
    { ...defaultPrefs(), speed: 3, down: true },
  );
  assert.deepEqual(parsePrefs({ keys: custom().keys, speed: null, down: 1 }), {
    ...defaultPrefs(),
    keys: custom().keys,
  });
  // Unknown fields are not carried along.
  assert.deepEqual(
    Object.keys(parsePrefs({ speed: 2, extra: 1, __proto__: { x: 1 } })).sort(),
    ["audioMs", "down", "keys", "offsetMs", "speed", "visualMs"],
  );
});

test("numbers are clamped to their limits, and offsets are whole milliseconds", () => {
  assert.equal(parsePrefs({ speed: 99 }).speed, MAX_SPEED);
  assert.equal(parsePrefs({ speed: 0 }).speed, MIN_SPEED);
  assert.equal(parsePrefs({ speed: -3 }).speed, MIN_SPEED);
  assert.equal(parsePrefs({ speed: 2.75 }).speed, 2.75);
  assert.equal(
    parsePrefs({ offsetMs: 9999, audioMs: 0 }).offsetMs,
    MAX_OFFSET_MS,
  );
  assert.equal(
    parsePrefs({ offsetMs: -9999, audioMs: 0 }).offsetMs,
    -MAX_OFFSET_MS,
  );
  assert.equal(parsePrefs({ audioMs: 9999 }).audioMs, MAX_AUDIO_MS);
  assert.equal(parsePrefs({ audioMs: -9999 }).audioMs, -MAX_AUDIO_MS);
  assert.equal(parsePrefs({ audioMs: 12.6 }).audioMs, 13);
  assert.equal(parsePrefs({ audioMs: "late" }).audioMs, 0);
  assert.equal(parsePrefs({ offsetMs: 37.6 }).offsetMs, 38);
  assert.equal(parsePrefs({ offsetMs: -12.4 }).offsetMs, -12);
  assert.equal(parsePrefs({ visualMs: 9999 }).visualMs, MAX_VISUAL_MS);
  assert.equal(parsePrefs({ visualMs: -9999 }).visualMs, -MAX_VISUAL_MS);
  assert.equal(parsePrefs({ visualMs: 14.5 }).visualMs, 15);
  // Not numbers at all: the defaults, not a limit.
  for (const bad of [Number.NaN, Infinity, -Infinity, "2", null]) {
    assert.equal(parsePrefs({ speed: bad }).speed, 1.5, String(bad));
    assert.equal(parsePrefs({ offsetMs: bad }).offsetMs, 0, String(bad));
    assert.equal(parsePrefs({ visualMs: bad }).visualMs, 0, String(bad));
  }
});

test("stored keys are filtered: reserved, malformed and repeated codes are dropped", () => {
  const parsed = parsePrefs({
    keys: {
      left: ["KeyQ", "Escape", 7, "Key Q"],
      down: ["KeyW", "KeyQ"],
      up: ["KeyE", "KeyE", "Tab", ""],
      right: ["KeyR", "x".repeat(25), "<b>", null],
      item: ["F5", "MetaLeft"],
    },
  });
  assert.deepEqual(parsed.keys, {
    left: ["KeyQ"],
    // KeyQ was already Left's: a key belongs to one action.
    down: ["KeyW"],
    up: ["KeyE"],
    right: ["KeyR"],
    item: [],
  });
  assert.equal(new Set(allKeys(parsed)).size, allKeys(parsed).length);
});

test("a stored layout that leaves an arrow without a key, or is malformed, is not used", () => {
  const good = custom().keys;
  for (const keys of [
    { ...good, up: [] },
    { ...good, up: ["Escape"] },
    // Up's only key is already Left's.
    { ...good, up: ["KeyQ"] },
    { ...good, right: undefined },
    { ...good, item: "Space" },
    { left: good.left, down: good.down, up: good.up, right: good.right },
    { ...good, left: ["KeyA", "KeyB", "KeyC", "KeyD", "KeyF"] },
  ]) {
    const parsed = parsePrefs({ keys, speed: 3 });
    assert.deepEqual(parsed.keys, defaultPrefs().keys, JSON.stringify(keys));
    assert.equal(parsed.speed, 3, "the other fields still count");
  }
  // The power-up alone may be without a key.
  assert.deepEqual(parsePrefs({ keys: { ...good, item: [] } }).keys.item, []);
});
