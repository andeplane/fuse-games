import assert from "node:assert/strict";
import test from "node:test";
import { ACTION, BOT, type StreamEntries } from "fuse-netcode";
import { dueReports, sendReport } from "../src/app/reports.js";
import {
  createRoom,
  DEFAULT_SETTINGS,
  foldTick,
  type FuseParticlesEntry,
} from "../src/game/index.js";
import { BATTLE_TIMEOUT_TICKS } from "../src/game/simulation.js";
import { fuseParticlesRegistration as registry } from "../src/platform.js";

const host = "a".repeat(24);

function finishedMatch() {
  const room = createRoom("setup", DEFAULT_SETTINGS);
  room.seats.set(host, {
    id: host,
    name: "Ada",
    slot: 0,
    bot: false,
    connected: true,
    generation: 1,
    avatarId: "robot",
  });
  foldTick(
    room,
    host,
    new Map<string, StreamEntries<FuseParticlesEntry>>([
      [
        host,
        {
          generation: 1,
          entries: [
            [1, 1, BOT, "add", "bot:1", "Bot 1", 1],
            [2, 1, ACTION, "start", "match"],
          ],
        },
      ],
    ]),
  );
  const battle = room.battle!;
  battle.tick = BATTLE_TIMEOUT_TICKS - 1;
  battle.cores[0]!.hp = 980;
  battle.cores[0]!.kills = 3;
  foldTick(room, host, new Map());
  assert.equal(room.stage, "over");
  return room;
}

test("only a confirmed human finisher owes one round and one match receipt", () => {
  const room = finishedMatch();
  const at = room.decidedTick!;
  const owed = (player: string, tick = at, sent: string[] = []) =>
    dueReports(room, player, tick, new Set(sent));
  assert.deepEqual(owed(host, at - 1), []);
  for (const absent of ["", "bot:1", "latecomer"])
    assert.deepEqual(owed(absent), []);
  const sent = owed(host);
  assert.deepEqual(
    sent.map((r) => [r.key, r.path, r.result.round]),
    [
      ["match:1", "round-results", 1],
      ["match:match", "results", undefined],
    ],
  );
  assert.deepEqual(sent[0]!.result.roundDuration, {
    version: 1,
    ticks: BATTLE_TIMEOUT_TICKS,
  });
  assert.deepEqual(owed(host, at + 1, ["match:1"]), sent.slice(1));
  assert.deepEqual(
    owed(
      host,
      at + 1,
      sent.map((r) => r.key),
    ),
    [],
  );
});

test("a transient reconnect refusal and a dropped connection retry the identical, authorized receipt", async () => {
  const room = finishedMatch();
  const report = dueReports(room, host, room.tick, new Set())[0]!;
  const requests: RequestInit[] = [];
  const delays: number[] = [];
  const result = await sendReport("/round-results", report, {
    roomToken: "seat",
    async fetch(_, init) {
      requests.push(init!);
      if (requests.length === 1) return new Response(null, { status: 403 });
      if (requests.length === 2) throw new Error("offline");
      return Response.json({ status: "confirmed" });
    },
    async wait(ms) {
      delays.push(ms);
    },
  });
  assert.equal(result, "confirmed");
  assert.deepEqual(delays, [1000, 2000]);
  assert.deepEqual(
    requests,
    Array(3).fill({
      method: "POST",
      body: JSON.stringify({ result: report.result }),
      keepalive: true,
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer seat",
      },
    }),
  );
});

test("pending votes, permanent refusals and exhausted retries stay distinct", async () => {
  const room = finishedMatch();
  const report = dueReports(room, host, room.tick, new Set())[1]!;
  for (const [code, expected, count] of [
    [202, "pending", 1],
    [422, "failed", 1],
    [503, "failed", 3],
  ] as const) {
    const headers: Headers[] = [];
    const outcome = await sendReport("/results", report, {
      async fetch(_, init) {
        headers.push(new Headers(init?.headers));
        return Response.json({}, { status: code });
      },
      async wait() {},
    });
    assert.equal(outcome, expected);
    assert.equal(headers.length, count);
    assert.ok(headers.every((h) => !h.has("Authorization")));
  }
});

test("the platform accepts a played result, refuses invented ranks, and gives no win on tied HP", () => {
  const room = finishedMatch();
  const [receipt] = dueReports(room, host, room.tick, new Set());
  const players = receipt!.result.players;
  assert.equal(players.length, 2);
  for (const player of players)
    assert.deepEqual(registry.parseStats(player, 1), player);
  const [first, second] = [players[0]!, players[1]!];
  assert.ok(registry.validField!(players));
  assert.ok(!registry.validField!([{ ...first, matchPlacement: 1 }, second]));
  assert.ok(!registry.validField!([first, { ...second, slot: first.slot }]));
  const tied = players.map((player) => ({
    ...player,
    hp: 900,
    matchScoreUnits: 900,
    matchPlacement: 1,
    roundWins: 0,
  }));
  assert.ok(registry.validField!(tied));
  assert.ok(!registry.validField!([{ ...tied[0]!, roundWins: 1 }, tied[1]!]));
  for (const invalid of [
    { side: 0 },
    { kills: -1 },
    { hp: 1001 },
    { slot: 0.5 },
    { matchPlacement: 0 },
    { roundsPlayed: 0, roundWins: 1 },
  ]) {
    assert.equal(registry.parseStats({ ...first, ...invalid }, 1), undefined);
  }
  const totals = registry.emptyTotals();
  registry.addTotals(totals, registry.credit(first, players));
  assert.deepEqual(totals, { totals: { matches: 1, wins: 0, kills: 3 } });
  assert.deepEqual(registry.parseTotals({ ...totals }), totals);
  assert.deepEqual(registry.parseTotals({}), registry.emptyTotals());
  assert.equal(
    registry.parseTotals({ totals: { matches: 1, wins: 0, kills: -1 } }),
    undefined,
  );
});
