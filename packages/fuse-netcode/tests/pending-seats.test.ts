import assert from "node:assert/strict";
import test from "node:test";
import {
  JOIN,
  LEAVE,
  SPECTATOR,
  type ManagementEntry,
  type Seat,
} from "../src/index.js";
import {
  findSlot,
  pendingSeats,
  reclaimableSeat,
} from "../src/pending-seats.js";

const player: Seat = {
  id: "p",
  name: "P",
  slot: 0,
  connected: true,
  bot: false,
};
const watcher: Seat = {
  id: "w",
  name: "W",
  slot: -1,
  connected: true,
  bot: false,
  watcher: true,
};

test("paired role switches reserve the incoming seat before either side has folded", () => {
  const queue: ManagementEntry[] = [
    [1, 10, JOIN, "other", "Other", 2, "fox", 1],
    [2, 11, LEAVE, "p"],
    [3, 11, SPECTATOR, "join", "p", "P", 1],
    [4, 11, SPECTATOR, "leave", "w"],
    [5, 11, JOIN, "w", "W", 0, "fox", 1],
  ];
  const pending = pendingSeats(
    queue,
    () => 10,
    (id) => [player, watcher].find((seat) => seat.id === id),
  );
  assert.equal(pending.seats, 0);
  assert.equal(pending.watchers, 0);
  assert.deepEqual([...pending.freed], ["p"]);
  assert.deepEqual([...pending.ids], ["p", "w"]);
  assert.deepEqual([...pending.slots], [0]);
  assert.equal(findSlot(3, [player], pending, 0), -1);
  assert.equal(findSlot(3, [player], pending, undefined), 1);
  assert.equal(findSlot(3, [player], pending, 2), 2);
});

test("reclaim a disconnected seat before a hidden one and exclude pending departures", () => {
  const hidden = { ...player, connected: false, away: true };
  const departed = { ...player, id: "gone", slot: 1, connected: false };
  const seats = [hidden, departed];
  const empty = pendingSeats(
    [],
    () => 10,
    () => undefined,
  );
  assert.equal(reclaimableSeat(2, seats, empty), departed);
  const leaving = pendingSeats(
    [[1, 11, LEAVE, "gone"]],
    () => 10,
    () => departed,
  );
  assert.equal(reclaimableSeat(2, seats, leaving), hidden);
});
