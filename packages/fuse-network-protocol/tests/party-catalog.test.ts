import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPick,
  defaultPlaylist,
  partyGame,
  partyGames,
  validPick,
  type PartyPick,
} from "../src/party-catalog.js";

test("the starting Cup is counted, and Bombers adapts to the human group", () => {
  for (const players of [2, 3, 4, 5]) {
    const picks = defaultPlaylist(players);
    assert.deepEqual(
      picks.map(({ gameId, rounds }) => [gameId, rounds]),
      [
        ["fuse-freight", 8],
        ["fuse-surge", 10],
        ["fuse-riders", 15],
        ["fuse-bombers", [7, 8, 9, 10][players - 2]],
        ["ball-bros", 5],
      ],
    );
    for (const pick of picks) {
      assert.equal(pick.minutes, 0);
      assert.equal(pick.preset, "standard");
      assert.ok(validPick(pick, players));
    }
    picks[0]!.rounds = 1;
    assert.equal(defaultPlaylist(players)[0]!.rounds, 8);
  }
  assert.deepEqual(defaultPlaylist(1), defaultPlaylist(2));
});

test("each supported preset is available only to compatible groups", () => {
  const everyGroup = [
    "ball-bros",
    "elasto-fuse",
    "fuse-bombers",
    "fuse-choppers",
    "fuse-drivers",
    "fuse-freight",
    "fuse-riders",
    "fuse-surge",
    "fusemania",
    "graveyard-shift",
    "hook-havok",
    "killer-fuse",
  ];
  const sports = ["fuse-volley", "fuseball"];
  assert.deepEqual(
    partyGames.map(({ id }) => id).sort(),
    [...everyGroup, ...sports].sort(),
  );
  for (const id of [...everyGroup, ...sports]) {
    const game = partyGame(id);
    assert.ok(game);
    assert.equal(game.presets[0]?.id, "standard");
    for (const players of [1, 2, 3, 4, 5, 6]) {
      const allowed = everyGroup.includes(id) ? [2, 3, 4, 5] : [2, 4];
      for (const preset of game.presets) {
        const pick: PartyPick = {
          ...defaultPick(id, players),
          preset: preset.id,
        };
        assert.equal(validPick(pick, players), allowed.includes(players), id);
      }
    }
  }
});

test("doubles require full partner rotations but duels can be a single match", () => {
  for (const id of ["fuseball", "fuse-volley"]) {
    const pick = defaultPick(id, 4);
    assert.equal(pick.rounds, 3);
    for (const rounds of [1, 2, 4]) {
      assert.ok(!validPick({ ...pick, rounds }, 4));
      assert.ok(validPick({ ...pick, rounds }, 2));
    }
    assert.ok(validPick({ ...pick, rounds: 6 }, 4));
    assert.ok(!validPick({ ...pick, minutes: 10 }, 2));
    assert.ok(!validPick({ ...pick, minutes: 10 }, 4));
  }
});

test("timed play is opt-in and requires a compatible game", () => {
  const freight = defaultPick("fuse-freight", 3);
  assert.ok(validPick({ ...freight, minutes: 1, preset: "short" }, 3));
  assert.ok(validPick({ ...freight, minutes: 30, rounds: 30 }, 3));
  for (const id of ["fuse-drivers", "fusemania"]) {
    assert.ok(!validPick({ ...defaultPick(id, 3), minutes: 10 }, 3));
  }
});

test("reject malformed, stale or out-of-bounds picks before admission", () => {
  const pick = defaultPick("fuse-surge", 2);
  assert.equal(partyGame("dice"), undefined);
  assert.throws(() => defaultPick("dice", 2), RangeError);
  for (const raw of [
    null,
    [pick],
    { ...pick, botCount: 3 },
    { ...pick, gameId: "dice" },
    { ...pick, gameId: "__proto__" },
    { ...pick, preset: "short" },
    { ...pick, preset: ["chill"] },
    { ...pick, rounds: 0 },
    { gameId: pick.gameId, rounds: 3, preset: "standard" },
  ]) {
    assert.equal(validPick(raw, 2), false);
  }
  for (const value of [-1, 0.5, 31, Infinity, NaN, "1", null, true]) {
    assert.equal(validPick({ ...pick, minutes: value }, 2), false);
    assert.equal(validPick({ ...pick, minutes: 10, rounds: value }, 2), false);
  }
});
