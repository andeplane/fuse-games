import assert from "node:assert/strict";
import test from "node:test";
import {
  partyStandings,
  partyRoundComplete,
  partySlots,
  defaultPick,
  validPartyConfig,
} from "../src/index.js";

const group = ["Ada", "Ben", "Cal", "Dee", "Eve"].map((id, slot) => ({
  id,
  name: id,
  slot,
  online: true,
  ready: true,
}));
test("a game is worth one set of placements, whether it had one round or thirty", () => {
  const three = group.slice(0, 3);
  const places = three.map(({ id }, i) => ({ id, place: i === 2 ? 3 : 1 }));
  let table = partyStandings(three, [], []);
  for (let i = 0; i < 30; i++) table = partyStandings(three, table, places);
  assert.deepEqual(
    table.map(({ place, points }) => [place, points]),
    [
      [1, 90],
      [1, 90],
      [3, 0],
    ],
  );
  const cup = partyStandings(three, [], table);
  assert.deepEqual(
    cup.map((p) => p.points),
    [3, 3, 0],
  );
  const comeback = partyStandings(
    three,
    cup,
    three.map(({ id }, i) => ({ id, place: i === 2 ? 1 : 2 })),
  );
  assert.deepEqual(
    comeback.map(({ place, points }) => [place, points]),
    [
      [1, 4],
      [1, 4],
      [1, 4],
    ],
  );
});
test("counted rounds have no clock cutoff and timed games end at a completed round", () => {
  const pick = defaultPick("fuse-freight", 2);
  assert.equal(
    partyRoundComplete(pick, { rounds: 7, elapsedMs: 700000 }),
    false,
  );
  assert.equal(
    partyRoundComplete(pick, { rounds: 8, elapsedMs: 300000 }),
    true,
  );
  const timed = { ...pick, minutes: 4 };
  assert.equal(
    partyRoundComplete(timed, { rounds: 12, elapsedMs: 239999 }),
    false,
  );
  assert.equal(
    partyRoundComplete(timed, { rounds: 3, elapsedMs: 250000 }),
    true,
  );
});
test("only distinct playable titles and enough home picks can be locked in", () => {
  const picks = [defaultPick("fuseball", 2), defaultPick("killer-fuse", 2)];
  const config = {
    picks,
    shared: false,
    homePicks: false,
    trailingPicks: true,
  };
  assert.ok(validPartyConfig(config, 2));
  assert.ok(!validPartyConfig({ ...config, picks: [picks[1], picks[1]] }, 2));
  assert.ok(!validPartyConfig({ ...config, homePicks: true }, 4));
  assert.ok(!validPartyConfig(config, 3));
});
test("four players each partner every rival and share Queen turns in Killer Fuse", () => {
  const players = group.slice(0, 4);
  for (const game of ["fuseball", "fuse-volley", "killer-fuse"]) {
    const seats = Array.from({ length: 6 }, (_, i) =>
      partySlots(players, game, i + 1),
    );
    for (const player of players) {
      const paired = seats.slice(0, 3).map((team) => {
        const at = team.find((s) => s.id === player.id)!.slot;
        return team.find((s) => s.slot !== at && s.slot % 2 === at % 2)!.id;
      });
      assert.equal(new Set(paired).size, 3);
      if (game === "killer-fuse")
        assert.equal(
          seats.filter((team) =>
            team.some((s) => s.id === player.id && s.slot < 2),
          ).length,
          3,
        );
    }
  }
});
test("the default Killer Fuse set shares Queen turns as evenly as possible", () => {
  for (const n of [2, 3, 4, 5]) {
    const players = group.slice(0, n);
    const { rounds } = defaultPick("killer-fuse", n);
    const queens = Array.from({ length: rounds }, (_, i) =>
      partySlots(players, "killer-fuse", i + 1).slice(0, 2),
    ).flat();
    const turns = players.map(
      ({ id }) => queens.filter((queen) => queen.id === id).length,
    );
    assert.ok(Math.min(...turns) >= 1);
    assert.ok(Math.max(...turns) - Math.min(...turns) <= 1);
  }
});
test("Killer Fuse rotates odd groups and never gives a bot a party seat", () => {
  for (const n of [2, 3, 5]) {
    const seats = Array.from({ length: n }, (_, i) =>
      partySlots(group.slice(0, n), "killer-fuse", i + 1),
    );
    assert.ok(seats.every((row) => row.length === n));
    for (const player of group.slice(0, n))
      assert.equal(
        seats.filter((team) =>
          team.some((s) => s.id === player.id && s.slot < 2),
        ).length,
        2,
      );
  }
});
