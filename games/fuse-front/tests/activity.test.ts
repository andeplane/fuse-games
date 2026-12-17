import assert from "node:assert/strict";
import test from "node:test";
import { createWorld, DRAW } from "../src/engine/index.js";
import { frontDecision, frontResults } from "../src/online/result.js";
import { frontRegistration } from "../src/platform.js";
import { dustBasin } from "./fixtures/maps.js";

test("activity labels identify both seats of the winning team even after roster reordering", () => {
  const world = createWorld(dustBasin(), [0, 1, 2, 3], 1);
  for (const winner of [0, 1, DRAW] as const) {
    world.winner = winner;
    const decision = frontDecision(world, [], 1);
    const match = frontResults("decision", decision)[1]!.result;
    match.players.reverse();
    const labels = match.players.map(
      (p) => frontRegistration.activityPlayer?.(p)?.label,
    );
    const title = frontRegistration.activity?.(match)?.title;
    assert.equal(labels[0], labels[2]);
    assert.equal(labels[1], labels[3]);
    assert.notEqual(labels[0], labels[1]);
    if (winner === DRAW) {
      assert.equal(title, "Draw");
    } else {
      const winning = match.players.findIndex((p) => p.roundWins === 1);
      const team = labels[winning]?.split(" · ")[0];
      assert.ok(team);
      assert.equal(title, team + " won");
    }
  }
});
