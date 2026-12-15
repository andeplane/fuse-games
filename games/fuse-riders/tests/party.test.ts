import test from "node:test";
import assert from "node:assert/strict";
import {
  addPlayer,
  createGame,
  eliminatePlayer,
  RIDER_COLORS,
  startMatch,
  step,
  toView,
} from "../src/engine/game.js";
import { partySettings, partyResult } from "../src/online/party.js";

test("a fresh Cup assignment advances rotating arenas and keeps fixed choices", () => {
  assert.equal(partySettings("classic", false, 2).map, "classic");
  assert.equal(partySettings("wrap", false, 3).map, "wrap");
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((round) => partySettings("standard", true, round).map),
    ["classic", "desert", "forest", "city", "classic"],
  );
});

test("the Cup uses a single round's frozen placements and counts only play time", () => {
  const settings = partySettings("classic", true, 2);
  assert.equal(settings.mode, "shared");
  const game = createGame("party", settings);
  for (const [slot, id] of ["a", "b", "c"].entries())
    addPlayer(game, {
      id,
      name: id,
      slot,
      color: RIDER_COLORS[slot]!,
      connected: true,
    });
  startMatch(game);
  for (let i = 0; i < 79; i++) step(game, new Map());
  assert.equal(partyResult(toView(game).decidedRound), undefined);
  eliminatePlayer(game, "b");
  eliminatePlayer(game, "c");
  step(game, new Map());
  assert.equal(game.phase, "matchOver");
  assert.deepEqual(partyResult(toView(game).decidedRound), {
    elapsedMs: 1000,
    places: [
      { id: "a", place: 1 },
      { id: "b", place: 2 },
      { id: "c", place: 2 },
    ],
  });
});
