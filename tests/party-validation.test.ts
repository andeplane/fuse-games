import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPick,
  type PartyCommand,
  type PartyConfig,
  type PartySnapshot,
} from "fuse-network-protocol";
import { createParty, snapshot, updateParty } from "../service/party-state.js";
import { validPartySnapshot } from "../site/party/validate.js";

const host = "a".repeat(24),
  guest = "b".repeat(24),
  tv = "c".repeat(24);
const freight = { ...defaultPick("fuse-freight", 2), rounds: 1 };
const surge = { ...defaultPick("fuse-surge", 2), rounds: 1 };

/** Exercise the public projections from the real service state transitions. */
function room() {
  const now = 10_000;
  const p = createParty("ABC123", { id: host, name: "Ada" }, now);
  let draw = 0;
  function command(id: string, event: PartyCommand) {
    const next = (++draw).toString(16);
    updateParty(
      p,
      id,
      event,
      {
        code: next.toUpperCase().padStart(6, "0"),
        attempt: next.padStart(32, "0"),
        secret: next.padStart(64, "0"),
      },
      now,
    );
    // The service provisions the newly created round before returning it.
    if (p.active) p.active.provisioned = true;
  }
  function view(id = host): PartySnapshot {
    const value: unknown = JSON.parse(JSON.stringify(snapshot(p, id)));
    assert.ok(validPartySnapshot(value));
    return value;
  }
  function setup(options: Partial<PartyConfig> = {}) {
    command(guest, { type: "join", name: "Gray", display: false });
    command(tv, { type: "join", name: "", display: true });
    command(host, {
      type: "config",
      revision: p.revision,
      config: {
        picks: [freight, surge],
        shared: false,
        homePicks: false,
        trailingPicks: false,
        ...options,
      },
    });
  }
  function start() {
    command(guest, {
      type: "ready",
      ready: true,
      lobbyGeneration: p.lobbyGeneration,
    });
    command(host, { type: "start", revision: p.revision });
  }
  function report(id: string) {
    command(id, {
      type: "report",
      receipt: {
        attempt: p.active!.attempt,
        elapsedMs: 24_000,
        places: [
          { id: host, place: 1 },
          { id: guest, place: 2 },
        ],
      },
    });
  }
  return { command, view, setup, start, report };
}

test("the client accepts lobby changes while preserving a now-incompatible playlist", () => {
  const { setup, command, view } = room();
  assert.equal(view().players.length, 1);
  setup({ picks: [defaultPick("fuseball", 2), freight] });
  command("d".repeat(24), { type: "join", name: "Fox", display: false });
  const lobby = view();
  assert.equal(lobby.players.length, 3);
  assert.equal(lobby.config.picks[0]?.gameId, "fuseball");
  assert.ok(view(tv).display);
});

test("the service's home picks, shared TV, round votes and game changes all validate", () => {
  const { setup, start, command, report, view } = room();
  setup({ shared: true, homePicks: true });
  command(host, {
    type: "home",
    lobbyGeneration: view().lobbyGeneration,
    pick: { ...freight, preset: "short", rounds: 2 },
  });
  command(guest, {
    type: "home",
    pick: surge,
    lobbyGeneration: view().lobbyGeneration,
  });
  start();
  assert.equal(view().assignment?.pick.preset, "short");
  assert.equal(view(guest).assignment?.host, false);
  assert.equal(view(tv).assignment?.display, true);
  report(host);
  assert.equal(view().pendingReports, 1);
  report(guest);
  assert.equal(view().assignment?.round, 2);
  report(host);
  report(guest);
  const result = view();
  assert.equal(result.phase, "results");
  command(host, {
    type: "next",
    gameId: surge.gameId,
    revision: result.revision,
  });
  assert.equal(view(tv).assignment?.round, 1);
  report(host);
  report(guest);
  assert.equal(view().phase, "finished");
});

test("a timed game can go beyond the suggested round count until a full round reaches the target", () => {
  const { setup, start, report, view } = room();
  setup({ picks: [{ ...freight, minutes: 1 }, surge] });
  start();
  for (let round = 1; round <= 3; round++) {
    assert.equal(view().assignment?.round, round);
    report(host);
    report(guest);
  }
  const result = view();
  assert.equal(result.phase, "results");
  assert.equal(result.elapsedMs, 72_000);
  assert.equal(result.results[0]?.rounds, 3);
});

test("a TV can follow standings without credentials in individual-device play", () => {
  const { setup, start, report, view } = room();
  setup({
    trailingPicks: true,
    picks: [freight, surge, { ...defaultPick("fuse-riders", 2), rounds: 1 }],
  });
  start();
  assert.equal(view(tv).assignment, undefined);
  assert.equal(validPartySnapshot({ ...view(), assignment: undefined }), false);
  assert.equal(
    validPartySnapshot({ ...view(tv), assignment: view().assignment }),
    false,
  );
  report(host);
  report(guest);
  const result = view(tv);
  assert.equal(result.chooserId, guest);
  assert.equal(validPartySnapshot({ ...result, chooserId: tv }), false);
  assert.equal(
    validPartySnapshot({ ...result, chooserUntil: undefined }),
    false,
  );
});

test("reject a corrupt snapshot as a whole before accepting the next good frame", () => {
  const { setup, start, view } = room();
  setup({ shared: true });
  start();
  const p = view();
  const a = p.assignment!;
  const [first, second] = p.players;
  for (const bad of [
    null,
    [],
    {},
    { ...p, revision: 0 },
    { ...p, code: "BAD" },
    { ...p, phase: "unknown" },
    { ...p, players: [null, second] },
    { ...p, players: [first, first] },
    { ...p, players: [first, { ...second, slot: first!.slot }] },
    { ...p, players: [first, { ...second, name: "Bad\nName" }] },
    { ...p, selfId: tv },
    { ...p, hostId: tv },
    { ...p, display: true },
    { ...p, scores: [p.scores[0], p.scores[0]] },
    { ...p, scores: [null, null] },
    { ...p, pendingReports: 3 },
    { ...p, disputed: true },
    { ...p, elapsedMs: -1 },
    { ...p, config: null },
    { ...p, remaining: [a.pick] },
    { ...p, remaining: [] },
    { ...p, results: [null] },
    { ...p, results: [{ gameId: "unknown", rounds: 1, standings: p.scores }] },
    { ...p, roundScores: [{ id: host, points: 0, place: 1 }] },
  ])
    assert.equal(validPartySnapshot(bad), false);
  for (const assignment of [
    null,
    { ...a, token: "bad" },
    { ...a, display: true },
    { ...a, round: 2 },
    { ...a, displayPeerId: undefined },
    { ...a, pick: surge },
    { ...a, pick: { ...a.pick, preset: "short" } },
    { ...a, seats: [{ ...a.seats[0], id: tv }, a.seats[1]] },
    {
      ...a,
      seats: [
        { ...a.seats[0], slot: 1 },
        { ...a.seats[1], slot: 0 },
      ],
    },
  ])
    assert.equal(validPartySnapshot({ ...p, assignment }), false);
  assert.ok(validPartySnapshot(p));
});
