import test from "node:test";
import assert from "node:assert/strict";
import { PRESENCE } from "fuse-netcode";
import { parseMatchResult, type AccountRules } from "fuse-platform";
import { TICK_MS, matchResult, roundResult } from "../src/game/index.js";
import {
  emptyFuseFrogsTotals,
  fuseFrogsRegistration as registration,
  parseFuseFrogsStats,
} from "../src/platform.js";
import {
  clearBoard,
  fold,
  runTo,
  solo,
  started,
} from "./fixtures/fuseFrogs.js";

const ACCOUNT: AccountRules = {
  validName: (value): value is string =>
    typeof value === "string" && /^[A-Za-z0-9 ]{1,18}$/.test(value),
  validAvatar: (value): value is string => value === "fox",
  nameRule: "A username is 1 to 18 characters",
  fallbackName: "Player",
};
const parse = (raw: unknown) => parseMatchResult(registration, ACCOUNT, raw);
const HEX = { a: "a".repeat(24), b: "b".repeat(24) };

test("a finished room's match and round receipts pass the platform's boundary", () => {
  const room = started();
  runTo(room, room.startMs / TICK_MS);
  clearBoard(room, "b");
  clearBoard(room, "b");
  clearBoard(room, "a");
  assert.equal(matchResult(room), undefined, "nothing before the end");
  runTo(room, 10_000);
  const match = matchResult(room)!;
  assert.equal(match.winnerId, "b");
  assert.equal(match.length, 1);
  assert.deepEqual(
    match.players.map((player) => [
      player.playerId,
      player.matchPlacement,
      player.swarms,
      player.matchScoreUnits,
      player.roundWins,
      player.earlyExits,
    ]),
    [
      ["a", 2, 1, 1, 0, 0],
      ["b", 1, 2, 2, 1, 0],
    ],
  );
  const round = roundResult(room, 1)!;
  assert.equal(round.round, 1);
  assert.equal(round.roundDuration!.ticks, room.endTick - room.startTick);
  assert.equal(roundResult(room, 2), undefined);
  // With the seats' ids as the platform's (24 hex characters), both parse.
  const rename = (raw: typeof match) =>
    JSON.parse(
      JSON.stringify(raw)
        .replaceAll('"a"', `"${HEX.a}"`)
        .replaceAll('"b"', `"${HEX.b}"`),
    ) as unknown;
  assert.ok(parse(rename(match)));
  assert.ok(parse(rename(round)));
});

test("a player who left is an early exit, and the round receipt rates only those still here", () => {
  const room = started();
  runTo(room, room.startMs / TICK_MS);
  clearBoard(room, "b");
  fold(room, { b: [[PRESENCE, "b", false, 1]] });
  runTo(room, 10_000);
  const match = matchResult(room)!;
  assert.equal(match.winnerId, "b");
  assert.equal(match.players.find((p) => p.playerId === "b")!.earlyExits, 1);
  const round = roundResult(room, 1)!;
  assert.equal(round.winnerId, "a");
  assert.deepEqual(
    round.players.map((player) => [player.playerId, player.matchPlacement]),
    [["a", 1]],
  );
});

test("a solo run reports one finisher, and the stats boundary refuses what a run cannot produce", () => {
  const room = solo();
  clearBoard(room, "solo", "solo");
  runTo(room, 10_000, "solo");
  const result = matchResult(room)!;
  assert.deepEqual(result.finishers, ["solo"]);
  const player = { ...result.players[0]!, playerId: HEX.a };
  assert.deepEqual(parseFuseFrogsStats(player, 1), player);
  for (const bad of [
    { ...player, taps: 0 },
    { ...player, swarms: 2 },
    { ...player, matchPlacement: 0 },
    { ...player, extra: 1 },
    { ...player, playerId: "solo" },
  ])
    assert.equal(parseFuseFrogsStats(bad, 1), undefined);
  // Totals add up runs and keep the best.
  const standing = registration.emptyTotals();
  registration.addTotals(
    standing,
    registration.credit(
      { ...player, swarms: 4, matchScoreUnits: 4, taps: 9 },
      [],
    ),
  );
  registration.addTotals(
    standing,
    registration.credit(
      { ...player, swarms: 2, matchScoreUnits: 2, taps: 5 },
      [],
    ),
  );
  assert.deepEqual(standing.totals, {
    ...emptyFuseFrogsTotals(),
    matches: 2,
    wins: 2,
    swarms: 6,
    taps: 14,
    bestSwarms: 4,
  });
  // A tie shares a placement but only the ranked winner (roundWins) credits a win.
  assert.equal(
    registration.credit(
      { ...player, matchPlacement: 1, roundWins: 0, matchWins: 0 },
      [],
    ).wins,
    0,
  );
});
