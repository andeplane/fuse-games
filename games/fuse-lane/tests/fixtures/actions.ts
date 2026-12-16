import assert from "node:assert/strict";
import { type FuseLaneRoom } from "../../src/game/room.js";
import { type PlayerState } from "../../src/game/state.js";
import { doorOf } from "../../src/game/streets.js";
import { act, fold } from "./lane.js";

/** Puts `id` inside `place` with a fresh clock, as if they had just walked in. */
export function standIn(
  room: FuseLaneRoom,
  id: string,
  place: number,
  time = 0,
): PlayerState {
  const player = room.players[id]!;
  player.pos = doorOf(place);
  player.dest = -1;
  player.inside = place;
  player.time = time;
  return player;
}

/** Logs one action for `id` at the next tick and folds it. */
export function doing(
  room: FuseLaneRoom,
  id: string,
  place: number,
  action: number,
  a = 0,
  b = 0,
): PlayerState {
  fold(room, { [id]: [act(room, place, action, a, b)] });
  return room.players[id]!;
}

/** Refused with a reason, but no hours or money spent. */
export function refused(
  player: PlayerState,
  why: RegExp,
  run: () => void,
): void {
  const { msgN, time, cash, bank } = player;
  run();
  assert.equal(player.msgN, msgN + 1, "it answers");
  assert.match(player.msg, why);
  assert.ok(player.msgBad);
  assert.deepEqual([player.time, player.cash, player.bank], [time, cash, bank]);
}

/** Nothing happened: no answer, no hours, no money. */
export function unchanged(player: PlayerState, run: () => void): void {
  const { msgN, time, cash, bank } = player;
  run();
  assert.deepEqual(
    [player.msgN, player.time, player.cash, player.bank],
    [msgN, time, cash, bank],
  );
}
