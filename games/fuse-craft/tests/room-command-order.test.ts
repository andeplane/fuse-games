import test from "node:test";
import assert from "node:assert/strict";
import {
  COMMANDS_PER_SEAT,
  neuralGame,
  type NeuralEntry,
} from "../src/online/game.js";

test("a seat on a retired stream spends its command budget on the current match only", () => {
  const room = neuralGame.createRoom("old", {
    mode: "sandbox",
    mapId: "sandbox-12",
    slot: 0,
    engine: {},
  });
  const tick = neuralGame.createTicker();
  function apply(entries: NeuralEntry[]) {
    tick(room, "guest", new Map([["guest", { generation: 1, entries }]]));
  }
  apply([[1, 1, 10, "guest", "A", 0, "brain", 1]]);
  apply([[2, 2, 14, "start", "current"]]);
  const action = (
    seq: number,
    matchId: string,
    enabled: boolean,
  ): NeuralEntry => [seq, 3, 1, matchId, { type: "setAutoExpand", enabled }];
  const commands = Array.from({ length: COMMANDS_PER_SEAT }, (_, i) =>
    action(i + 4, "current", i === COMMANDS_PER_SEAT - 1),
  );
  const active = [
    action(3, "old", false),
    ...commands,
    action(4 + COMMANDS_PER_SEAT, "current", false),
  ];
  tick(
    room,
    "guest",
    new Map([
      [
        "guest",
        {
          generation: 2,
          entries: [action(1, "current", false)],
          retired: [{ generation: 1, entries: active }],
        },
      ],
    ]),
  );
  assert.equal(room.stage, "running");
  assert.equal(room.world.players[0]?.autoExpand, true);
  assert.equal(room.world.players[0]?.sequence, COMMANDS_PER_SEAT - 1);
});
