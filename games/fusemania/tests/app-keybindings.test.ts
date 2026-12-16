import test from "node:test";
import assert from "node:assert/strict";
import {
  ACTIONS,
  COLUMN_ACTIONS,
  MAX_KEYS,
  RESERVED_CODES,
  actionOf,
  bindKey,
  defaultPrefs,
  keyLabel,
  unbindKey,
} from "../src/app/prefs.js";
import { allKeys } from "./fixtures/prefs.js";

// ---- binding ----

test("binding a key adds it to the action and leaves the original alone", () => {
  const prefs = defaultPrefs(),
    before = structuredClone(prefs);
  const next = bindKey(prefs, "left", "KeyF");
  assert.deepEqual(next.keys.left, ["KeyA", "KeyJ", "ArrowLeft", "KeyF"]);
  assert.deepEqual(prefs, before);
  assert.notEqual(next, prefs);
  assert.notEqual(next.keys.down, prefs.keys.down, "nothing is shared");
  assert.deepEqual(
    { ...next, keys: { ...next.keys, left: before.keys.left } },
    before,
    "only that action changed",
  );
  assert.equal(actionOf(next, "KeyF"), "left");
  assert.equal(actionOf(prefs, "KeyF"), undefined);
});

test("a key belongs to one action: binding it elsewhere moves it", () => {
  const prefs = defaultPrefs();
  const next = bindKey(prefs, "item", "KeyS");
  assert.deepEqual(next.keys.item, ["Space", "KeyS"]);
  assert.deepEqual(next.keys.down, ["KeyK", "ArrowDown"]);
  assert.equal(actionOf(next, "KeyS"), "item");
  assert.equal(new Set(allKeys(next)).size, allKeys(next).length);
  // Every binding, in any order, keeps that true.
  let state = defaultPrefs();
  const presses: [number, string][] = [
    [0, "KeyS"],
    [1, "KeyA"],
    [2, "Space"],
    [4, "KeyW"],
    [3, "KeyS"],
    [0, "ArrowRight"],
    [4, "KeyA"],
    [2, "KeyD"],
  ];
  for (const [index, key] of presses) {
    state = bindKey(state, ACTIONS[index]!, key);
    assert.equal(new Set(allKeys(state)).size, allKeys(state).length);
    assert.ok(COLUMN_ACTIONS.every((action) => state.keys[action].length > 0));
    assert.ok(ACTIONS.every((action) => state.keys[action].length <= MAX_KEYS));
  }
});

test("an action holds MAX_KEYS keys: the oldest drops for a new one", () => {
  let prefs = bindKey(defaultPrefs(), "left", "KeyF");
  assert.equal(prefs.keys.left.length, MAX_KEYS);
  prefs = bindKey(prefs, "left", "KeyG");
  assert.deepEqual(prefs.keys.left, ["KeyJ", "ArrowLeft", "KeyF", "KeyG"]);
  assert.equal(actionOf(prefs, "KeyA"), undefined, "the dropped key is free");
  // Binding a key the action already has makes it the newest, and drops nothing.
  prefs = bindKey(prefs, "left", "KeyJ");
  assert.deepEqual(prefs.keys.left, ["ArrowLeft", "KeyF", "KeyG", "KeyJ"]);
});

test("an arrow never loses its last key", () => {
  const prefs = defaultPrefs();
  prefs.keys.down = ["KeyS"];
  // Taking Down's only key for another action is refused outright.
  assert.equal(bindKey(prefs, "left", "KeyS"), prefs);
  assert.equal(bindKey(prefs, "item", "KeyS"), prefs);
  // Removing it is refused too.
  assert.equal(unbindKey(prefs, "down", "KeyS"), prefs);
  assert.deepEqual(prefs.keys.down, ["KeyS"]);
  // With a second key the first is free to go either way.
  const two = bindKey(prefs, "down", "KeyX");
  assert.deepEqual(bindKey(two, "left", "KeyS").keys.down, ["KeyX"]);
  assert.deepEqual(unbindKey(two, "down", "KeyS").keys.down, ["KeyX"]);
  assert.equal(
    unbindKey(unbindKey(two, "down", "KeyS"), "down", "KeyX").keys.down.length,
    1,
  );
});

test("removing a key leaves the rest, and the power-up may end with none", () => {
  const prefs = defaultPrefs(),
    before = structuredClone(prefs);
  const next = unbindKey(prefs, "up", "KeyI");
  assert.deepEqual(next.keys.up, ["KeyW", "ArrowUp"]);
  assert.deepEqual(prefs, before, "the original is untouched");
  assert.notEqual(next.keys.left, prefs.keys.left);
  const none = unbindKey(prefs, "item", "Space");
  assert.deepEqual(none.keys.item, []);
  assert.equal(actionOf(none, "Space"), undefined);
  // A key the action does not have changes nothing that matters.
  assert.deepEqual(unbindKey(prefs, "up", "KeyZ"), before);
  assert.deepEqual(unbindKey(prefs, "up", "KeyA"), before, "Left keeps its A");
});

test("reserved and malformed keys are never bound", () => {
  const prefs = defaultPrefs();
  assert.deepEqual(RESERVED_CODES, [
    "Escape",
    "Tab",
    "KeyM",
    "MetaLeft",
    "MetaRight",
    "F5",
    "F11",
    "F12",
  ]);
  for (const key of [
    ...RESERVED_CODES,
    "",
    "Key A",
    "Key-A",
    "<script>",
    "x".repeat(25),
  ]) {
    for (const action of ACTIONS)
      assert.equal(bindKey(prefs, action, key), prefs, `${action} ${key}`);
    assert.equal(actionOf(prefs, key), undefined);
  }
  // Their neighbours are ordinary keys.
  for (const key of [
    "F1",
    "F10",
    "ShiftLeft",
    "Enter",
    "Numpad0",
    "IntlBackslash",
  ])
    assert.equal(actionOf(bindKey(prefs, "item", key), key), "item", key);
});

test("actionOf finds the action a key is on", () => {
  const prefs = defaultPrefs();
  assert.equal(actionOf(prefs, "KeyA"), "left");
  assert.equal(actionOf(prefs, "ArrowDown"), "down");
  assert.equal(actionOf(prefs, "KeyI"), "up");
  assert.equal(actionOf(prefs, "KeyL"), "right");
  assert.equal(actionOf(prefs, "Space"), "item");
  assert.equal(actionOf(prefs, "KeyZ"), undefined);
});

// ---- labels ----

test("a key is labelled as the player reads it", () => {
  const labels: [string, string][] = [
    ["KeyA", "A"],
    ["KeyZ", "Z"],
    ["Digit7", "7"],
    ["ArrowLeft", "←"],
    ["ArrowDown", "↓"],
    ["ArrowUp", "↑"],
    ["ArrowRight", "→"],
    ["Space", "SPACE"],
    ["Enter", "ENTER"],
    ["ShiftLeft", "L SHIFT"],
    ["ShiftRight", "R SHIFT"],
    ["ControlLeft", "L CTRL"],
    ["ControlRight", "R CTRL"],
    ["AltLeft", "L ALT"],
    ["AltRight", "R ALT"],
    ["Backspace", "BKSP"],
    ["Numpad4", "NUM 4"],
    ["NumpadEnter", "NUM ENTER"],
    ["Semicolon", "SEMICOLON"],
    ["F1", "F1"],
  ];
  for (const [key, label] of labels) assert.equal(keyLabel(key), label, key);
  // Every default key has a short label, and no two keys of the defaults read alike.
  const shown = allKeys(defaultPrefs()).map(keyLabel);
  assert.ok(shown.every((label) => label.length > 0 && label.length <= 5));
  assert.equal(new Set(shown).size, shown.length);
});
