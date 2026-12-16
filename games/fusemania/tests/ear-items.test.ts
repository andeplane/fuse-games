import test from "node:test";
import assert from "node:assert/strict";
import {
  ATTACK_LEAD_MS,
  BATTLE_MODE,
  FADE,
  FADE_EXTRA_MS,
  ITEM_MS,
  PINGPONG,
  SHIELD,
  USE,
  cloneWorld,
  createWorld,
  decodeWorld,
  encodeWorld,
  stepWorld,
  type World,
} from "../src/engine/index.js";
import { testLibrary } from "./fixtures/songs.js";

const library = testLibrary();

function battle({
  riders,
  seed,
  bots = [],
}: {
  riders: number;
  seed: number;
  bots?: readonly number[];
}) {
  const made = createWorld(
    library,
    "grid",
    BATTLE_MODE,
    seed,
    Array.from({ length: riders }, (_, index) => ({
      id: `p${index}`,
      bot: bots.includes(index),
      chart: 0,
    })),
    1000,
  );
  assert.ok(made);
  while (made.ms < 1000) stepWorld(library, made, []);
  return made;
}
/** Slot 0 throws `item`; returns who is under it afterwards. */
function thrown(state: World, item: number): number[] {
  state.players[0]!.item = item;
  stepWorld(library, state, [{ slot: 0, code: USE, ms: state.ms }]);
  return state.players.flatMap((player, slot) =>
    player.effects.some((effect) => effect[0] === item) ? [slot] : [],
  );
}

test("an attack on the ears lands on exactly one rival, the same one on every device", () => {
  const hit = new Set<number>();
  for (let seed = 1; seed <= 60; seed++) {
    for (const item of [FADE, PINGPONG]) {
      const state = battle({ riders: 4, seed }),
        twin = cloneWorld(state),
        sent = decodeWorld(library, encodeWorld(state));
      assert.ok(sent);
      const targets = thrown(state, item);
      assert.equal(targets.length, 1, "one rival");
      assert.notEqual(targets[0], 0, "never the thrower");
      // A copy of the world and one that went over the wire pick the same rival for the same length.
      assert.deepEqual(thrown(twin, item), targets);
      assert.deepEqual(thrown(sent, item), targets);
      assert.deepEqual(twin.players, state.players);
      assert.deepEqual(sent.players, state.players);
      hit.add(targets[0]!);
    }
  }
  assert.deepEqual([...hit].sort(), [1, 2, 3], "every rival gets a turn");
});

test("a fade lasts five to ten seconds and starts after the warning", () => {
  const lengths = new Set<number>();
  for (let seed = 1; seed <= 80; seed++) {
    const state = battle({ riders: 2, seed });
    assert.deepEqual(thrown(state, FADE), [1]);
    const [, from, until, by] = state.players[1]!.effects[0]!;
    assert.equal(from, state.ms + ATTACK_LEAD_MS);
    assert.equal(by, 0);
    assert.ok(until - from >= 5000 && until - from <= 10_000);
    assert.equal(ITEM_MS[FADE]! + FADE_EXTRA_MS, 10_000);
    lengths.add(until - from);
  }
  assert.ok(lengths.size > 40, "the length varies with the seed");
  // Ping-pong is always its own length.
  const state = battle({ riders: 2, seed: 5 });
  thrown(state, PINGPONG);
  const [, from, until] = state.players[1]!.effects[0]!;
  assert.equal(until - from, ITEM_MS[PINGPONG]);
});

test("a rider is picked over a bot, a shield swallows it, and the score is untouched", () => {
  for (let seed = 1; seed <= 30; seed++) {
    // Slots 1 and 3 are bots: only slot 2 can hear.
    assert.deepEqual(
      thrown(battle({ riders: 4, seed, bots: [1, 3] }), FADE),
      [2],
    );
    // Only bots to throw at: one of them takes it.
    assert.equal(
      thrown(battle({ riders: 3, seed, bots: [1, 2] }), PINGPONG).length,
      1,
    );
  }
  const state = battle({ riders: 2, seed: 9 });
  state.players[1]!.item = SHIELD;
  stepWorld(library, state, [{ slot: 1, code: USE, ms: state.ms }]);
  const scores = state.players.map((player) => player.score);
  assert.deepEqual(thrown(state, FADE), []);
  assert.equal(state.players[1]!.shield, 0);
  assert.equal(state.players[1]!.blocked, state.ms);
  assert.deepEqual(
    state.players.map((player) => player.score),
    scores,
  );
});
