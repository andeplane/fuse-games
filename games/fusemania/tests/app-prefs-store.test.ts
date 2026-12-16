import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_OFFSET_MS,
  MAX_SPEED,
  PREFS_KEY,
  defaultPrefs,
  loadPrefs,
  parsePrefs,
  savePrefs,
  type Prefs,
  type PrefsStore,
} from "../src/app/prefs.js";
import { custom } from "./fixtures/prefs.js";

/** A store that keeps what it is given and counts the calls. */
function fakeStore(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(PREFS_KEY, initial);
  const log = { reads: 0, writes: 0 };
  const store: PrefsStore = {
    getItem(key) {
      log.reads++;
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      log.writes++;
      data.set(key, value);
    },
  };
  return { store, data, log };
}
// ---- storage ----

test("preferences survive a save and a load", () => {
  const { store, data, log } = fakeStore();
  assert.deepEqual(loadPrefs(store), defaultPrefs(), "nothing stored yet");
  const prefs = custom();
  savePrefs(store, prefs);
  assert.equal(log.writes, 1);
  assert.deepEqual([...data.keys()], [PREFS_KEY]);
  assert.deepEqual(loadPrefs(store), prefs);
  assert.deepEqual(prefs, custom(), "saving does not change what was saved");
});

test("what is saved is always valid, whatever it was given", () => {
  const { store, data } = fakeStore();
  const wild: Prefs = {
    keys: {
      left: ["KeyQ", "Escape"],
      down: ["KeyW"],
      up: ["KeyE"],
      right: ["KeyR"],
      item: ["KeyQ"],
    },
    speed: 40,
    down: true,
    offsetMs: 1e6,
    visualMs: -12.7,
    audioMs: 61.2,
  };
  savePrefs(store, wild);
  assert.deepEqual(JSON.parse(data.get(PREFS_KEY)!), {
    keys: {
      left: ["KeyQ"],
      down: ["KeyW"],
      up: ["KeyE"],
      right: ["KeyR"],
      item: [],
    },
    speed: MAX_SPEED,
    down: true,
    offsetMs: MAX_OFFSET_MS,
    visualMs: -13,
    audioMs: 61,
  });
});

test("an input offset too large to be a keyboard's, from before the audio offset, becomes the audio offset", () => {
  // Bluetooth sound calibrated into the input offset: the room would pull such presses to its tick.
  const moved = parsePrefs({ offsetMs: 230, visualMs: 5 });
  assert.equal(moved.offsetMs, 0);
  assert.equal(moved.audioMs, 230);
  assert.equal(moved.visualMs, 5);
  assert.deepEqual(
    [
      parsePrefs({ offsetMs: -300 }).offsetMs,
      parsePrefs({ offsetMs: -300 }).audioMs,
    ],
    [0, -300],
  );
  // One that fits stays where it is, and a stored audio offset is never overwritten.
  assert.deepEqual(
    [
      parsePrefs({ offsetMs: 90 }).offsetMs,
      parsePrefs({ offsetMs: 90 }).audioMs,
    ],
    [90, 0],
  );
  assert.deepEqual(
    [
      parsePrefs({ offsetMs: 230, audioMs: 40 }).offsetMs,
      parsePrefs({ offsetMs: 230, audioMs: 40 }).audioMs,
    ],
    [MAX_OFFSET_MS, 40],
  );
  // Saved once, it loads the same: the move happens one time.
  assert.deepEqual(parsePrefs(JSON.parse(JSON.stringify(moved))), moved);
});

test("a stored value that is not preferences loads as the defaults", () => {
  for (const stored of [
    "",
    "{",
    "not json",
    "null",
    "42",
    '"prefs"',
    "[]",
    "{}",
    '{"keys":{"left":[]}}',
  ])
    assert.deepEqual(
      loadPrefs(fakeStore(stored).store),
      defaultPrefs(),
      stored,
    );
  // What is valid in a partly broken value still counts.
  assert.deepEqual(
    loadPrefs(fakeStore('{"speed":3,"down":true,"keys":7}').store),
    { ...defaultPrefs(), speed: 3, down: true },
  );
});

test("a store that throws costs only the remembered choice", () => {
  const refusing: PrefsStore = {
    getItem() {
      throw new Error("storage is blocked");
    },
    setItem() {
      throw new Error("quota exceeded");
    },
  };
  assert.deepEqual(loadPrefs(refusing), defaultPrefs());
  assert.doesNotThrow(() => savePrefs(refusing, custom()));
  // A store that reads but cannot write still gives what it has.
  const { store } = fakeStore(JSON.stringify(custom()));
  const readOnly: PrefsStore = {
    getItem: (key) => store.getItem(key),
    setItem() {
      throw new Error("read only");
    },
  };
  savePrefs(readOnly, defaultPrefs());
  assert.deepEqual(loadPrefs(readOnly), custom());
});
