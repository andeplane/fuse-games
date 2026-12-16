import test from "node:test";
import assert from "node:assert/strict";
import { JOIN, type StreamEntries } from "fuse-netcode";
import {
  SIDE,
  createRoom,
  DEFAULT_SETTINGS,
  settingsFor,
  foldTick,
  type Entry,
} from "../src/online/game.js";

test("only the current seat generation can switch sides, at most once per tick", () => {
  const room = createRoom("m0", settingsFor(DEFAULT_SETTINGS, 2));
  function fold(player: string, generation: number, entries: Entry[]) {
    const streams = new Map<string, StreamEntries<Entry>>([
      [player, { generation, entries }],
    ]);
    foldTick(room, "a", streams);
  }
  fold("a", 1, [
    [1, 1, JOIN, "a", "Ada", 0, "robot", 1],
    [2, 1, JOIN, "b", "Bo", 1, "cat", 1],
  ]);
  fold("b", 2, [[1, 2, SIDE, "m0"]]);
  assert.equal(room.seats.get("b")?.slot, 1);
  fold("b", 1, [
    [2, 3, SIDE, "old"],
    [3, 3, SIDE, "m0"],
    [4, 3, SIDE, "m0"],
  ]);
  assert.equal(room.seats.get("b")?.slot, 2);
});
