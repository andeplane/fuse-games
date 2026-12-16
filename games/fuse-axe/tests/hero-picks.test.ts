import assert from "node:assert/strict";
import test from "node:test";
import { JOIN, type StreamEntries } from "fuse-netcode";
import {
  createRoom,
  DEFAULT_SETTINGS,
  foldTick,
  PICK,
  type Entry,
} from "../src/online/game.js";

test("the last pick by sequence wins on the generation the seat still follows", () => {
  const room = createRoom("m0", DEFAULT_SETTINGS);
  const advance = (stream: StreamEntries<Entry>) =>
    foldTick(room, "a", new Map([["a", stream]]));
  advance({
    generation: 1,
    entries: [[1, 1, JOIN, "a", "Ada", 0, "brakka", 1]],
  });
  advance({
    generation: 2,
    entries: [[1, 2, PICK, "brakka"]],
    retired: [
      {
        generation: 1,
        entries: [
          [3, 2, PICK, "gorm"],
          [2, 2, PICK, "rhea"],
          [4, 3, PICK, "brakka"],
        ],
      },
    ],
  });
  assert.equal(room.seats.get("a")?.avatarId, "gorm");
});
