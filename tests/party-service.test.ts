import type { Rooms } from "../service/party-service.js";
import test from "node:test";
import assert from "node:assert/strict";
import {
  createDevRoomService,
  MemoryRoomDatabase,
  peerId,
  RoomError,
} from "fuse-network-be";
import {
  defaultPick,
  partyGames,
  type PartyCommand,
  type PartySnapshot,
  type PartyReceipt,
} from "fuse-network-protocol";
import { MemoryPartyDatabase } from "../service/party-database.js";
import { PARTY_LIFETIME_MS } from "../service/party-state.js";
import { parseStoredParty } from "../service/party-storage.js";
import { partyHttp, PartyService } from "../service/party.js";

const host = "a".repeat(64),
  guest = "b".repeat(64),
  display = "c".repeat(64),
  third = "d".repeat(64);
const sync = { type: "sync", revision: -1 } as const;
const join = (name: string, display = false) =>
  ({ type: "join", display, name }) as const;
const config = {
  picks: ["fuse-freight", "fuse-surge"].map((id) => ({
    ...defaultPick(id, 2),
    rounds: 1,
  })),
  shared: false,
  homePicks: false,
  trailingPicks: false,
};

async function setup(failures: number[] = [], capacity = 60) {
  let time = 100_000,
    sequence = 0;
  const now = () => time;
  const db = new MemoryPartyDatabase(now);
  const provisions = new Map<string, string[]>();
  let calls = 0;
  const rooms: Rooms = {
    database: new MemoryRoomDatabase(),
    gameIds: new Set(partyGames.map((g) => g.id)),
    async provisionPartyRoom(code, incarnation, gameId, token, allowed) {
      const failure = failures.shift();
      if (failure) throw new RoomError(failure, "Provision interrupted");
      assert.ok(allowed.includes(peerId(token)));
      const value = [code, gameId, token, ...allowed];
      if (provisions.has(incarnation))
        assert.deepEqual(provisions.get(incarnation), value);
      provisions.set(incarnation, value);
      calls++;
    },
  };
  const timers = new Set<() => void>();
  let reserved = 0;
  const environment = {
    now,
    reservePartyPoll: () => {
      if (reserved >= capacity) return;
      reserved++;
      return () => {
        reserved--;
      };
    },
    draw() {
      const i = (++sequence).toString(16);
      return {
        secret: i.padStart(64, "0"),
        attempt: i.padStart(32, "0"),
        code: i.toUpperCase().padStart(6, "0"),
      };
    },
    schedule(callback: () => void) {
      timers.add(callback);
      return () => timers.delete(callback);
    },
  };
  const a = new PartyService(db, rooms, environment);
  const b = new PartyService(db, rooms, environment);
  const created = await a.run(
    { token: host, command: { type: "create", name: "Ada" } },
    "host",
  );
  const { code } = created;
  const send = (token: string, command: PartyCommand, service = a) =>
    service.run({ token, code, command }, "test");
  function checkStored() {
    return db.transact(code, (state) => ({
      result: parseStoredParty({ payload: JSON.stringify(state) }, code),
    }));
  }
  return {
    send,
    created,
    provisions,
    a,
    b,
    reserved: () => reserved,
    checkStored,
    timers,
    calls: () => calls,
    advance: (ms: number) => {
      time += ms;
    },
  };
}

function receipt(s: PartySnapshot, elapsedMs = 60_000): PartyReceipt {
  return {
    attempt: s.assignment!.attempt,
    elapsedMs,
    places: s.players.map(({ id }, i) => ({ id, place: i + 1 })),
  };
}

test("two gateways keep one TV and two seats while one confirmed result advances from Freight to Surge", async () => {
  const { send, provisions, b, checkStored, calls } = await setup();
  await send(guest, join("Ben"));
  const tv = await send(display, join("", true));
  await assert.rejects(
    send(guest, { type: "config", config, revision: tv.revision }),
    { status: 403 },
  );
  const { lobbyGeneration } = await send(host, {
    type: "config",
    revision: tv.revision,
    config: { ...config, shared: true },
  });
  const ready = await send(guest, {
    type: "ready",
    ready: true,
    lobbyGeneration,
  });
  const start = { type: "start", revision: ready.revision } as const;
  const view = await send(host, start);
  await assert.rejects(send(host, start, b), { status: 409 });
  const tvView = await send(display, sync, b);
  const other = await send(guest, sync, b);
  const assignment = view.assignment!;
  assert.equal(assignment.pick.gameId, "fuse-freight");
  assert.ok(assignment.host);
  assert.equal(tvView.assignment?.display, true);
  assert.equal(assignment.displayPeerId, peerId(tvView.assignment!.token));
  assert.equal(
    other.assignment!.seats[1]!.peerId,
    peerId(other.assignment!.token),
  );
  assert.ok(!JSON.stringify(other).includes(assignment.token));
  assert.deepEqual(other.assignment!.seats, assignment.seats);
  assert.equal(calls(), 1, "all gateways share the issued assignment");
  const vote = receipt(view, 75_000);
  await assert.rejects(send(display, { type: "report", receipt: vote }), {
    status: 403,
  });
  const partial = await send(host, { type: "report", receipt: vote });
  assert.equal(partial.pendingReports, 1);
  assert.equal((await checkStored())?.phase, "playing");
  const repeat = await send(host, { type: "report", receipt: vote });
  assert.equal(repeat.revision, partial.revision);
  const delayed = send(host, { type: "sync", revision: partial.revision });
  const result = await send(
    guest,
    {
      type: "report",
      receipt: { ...vote, places: [...vote.places].reverse() },
    },
    b,
  );
  assert.equal(result.phase, "results");
  assert.equal((await delayed).revision, result.revision);
  assert.equal(result.elapsedMs, 75_000);
  assert.deepEqual(
    result.scores.map((s) => s.points),
    [2, 0],
  );
  const next = await send(host, {
    type: "next",
    revision: result.revision,
    gameId: "fuse-surge",
  });
  assert.equal(next.assignment?.pick.gameId, "fuse-surge");
  assert.equal(provisions.size, 2);
  assert.notEqual(next.assignment?.attempt, vote.attempt);
  assert.deepEqual(next.players, view.players);
  assert.deepEqual(
    await send(host, { type: "report", receipt: vote }, b),
    next,
  );
  const final = receipt(next);
  final.places[1]!.place = 1;
  await send(guest, { type: "report", receipt: final }, b);
  const finished = await send(host, { type: "report", receipt: final });
  assert.equal(finished.phase, "finished");
  assert.deepEqual(
    finished.scores.map((s) => s.points),
    [3, 1],
  );
  assert.equal((await checkStored())?.results.length, 2);
  const lobby = await send(host, {
    type: "lobby",
    revision: finished.revision,
  });
  assert.equal(lobby.phase, "lobby");
  assert.equal(lobby.results.length, 0);
  assert.equal(lobby.config.shared, true);
});

test("conflicting reports hold the Cup, retries preserve confirmed time, and a new host fences stale commands", async () => {
  const { send, advance, b, checkStored } = await setup();
  const joined = await send(guest, join("Ben"));
  const picks = [{ ...config.picks[0]!, minutes: 2 }, config.picks[1]!];
  const { lobbyGeneration } = await send(host, {
    type: "config",
    revision: joined.revision,
    config: { ...config, picks },
  });
  const ready = await send(guest, {
    type: "ready",
    ready: true,
    lobbyGeneration,
  });
  const start = await send(host, { type: "start", revision: ready.revision });
  const vote = receipt(start, 75_000);
  await send(host, { type: "report", receipt: vote });
  const second = await send(guest, { type: "report", receipt: vote });
  assert.equal(second.assignment?.round, 2);
  assert.equal(second.elapsedMs, 75_000);
  await send(host, { type: "report", receipt: receipt(second, 75_000) });
  const disputed = await send(guest, {
    type: "report",
    receipt: receipt(second, 66_000),
  });
  assert.equal(disputed.disputed, true);
  assert.equal(disputed.results.length, 0);
  const attempt = disputed.assignment!.attempt;
  advance(40_000);
  const transfer = await send(guest, sync, b);
  assert.equal(transfer.hostId, joined.selfId);
  assert.equal(
    transfer.assignment?.host,
    false,
    "the active child keeps its own manager",
  );
  const returned = await send(host, sync);
  assert.equal(returned.hostId, joined.selfId);
  await assert.rejects(send(host, { type: "retry", attempt }), { status: 403 });
  const retry = await send(guest, { type: "retry", attempt }, b);
  assert.equal(retry.assignment!.round, 2);
  assert.equal(retry.assignment!.host, true);
  assert.equal(retry.elapsedMs, 75_000);
  await assert.rejects(send(guest, { type: "retry", attempt }), {
    status: 409,
  });
  const confirmed = receipt(retry, 75_000);
  await send(guest, { type: "report", receipt: confirmed }, b);
  const game = await send(host, { type: "report", receipt: confirmed });
  assert.equal(game.results[0]!.rounds, 2);
  assert.equal(game.elapsedMs, 150_000);
  assert.deepEqual(
    game.scores.map((s) => s.points),
    [2, 0],
  );
  assert.equal((await checkStored())?.phase, "results");
  advance(PARTY_LIFETIME_MS);
  await assert.rejects(send(host, sync), { status: 404 });
});

test("home selections, active roster and malformed inputs are checked independently of the client", async () => {
  const { a, send, created, checkStored } = await setup();
  await assert.rejects(a.run(null, "test"), { status: 400 });
  await assert.rejects(a.run([], "test"), { status: 401 });
  await assert.rejects(send(guest, sync), { status: 403 });
  await assert.rejects(send("bad", join("Ben")), { status: 401 });
  await assert.rejects(
    send(host, {
      type: "config",
      revision: created.revision,
      config: { ...config, picks: [] },
    }),
    { status: 400 },
  );
  const joined = await send(guest, join("Ben"));
  const { lobbyGeneration } = await send(host, {
    type: "config",
    revision: joined.revision,
    config: { ...config, homePicks: true },
  });
  await send(host, { type: "home", pick: config.picks[0]!, lobbyGeneration });
  await assert.rejects(
    send(guest, { type: "home", pick: config.picks[0]!, lobbyGeneration }),
    {
      status: 409,
    },
  );
  await send(guest, { type: "home", pick: config.picks[1]!, lobbyGeneration });
  const incompatible = await send(third, join("Cia"));
  assert.equal((await checkStored())?.config.picks.length, 2);
  await assert.rejects(
    send(host, { type: "start", revision: incompatible.revision }),
    { status: 409 },
  );
  const after = await send(third, { type: "leave" });
  await assert.rejects(
    send(guest, { type: "ready", ready: true, lobbyGeneration }),
    { status: 409 },
  );
  const ready = await send(guest, {
    type: "ready",
    ready: true,
    lobbyGeneration: after.lobbyGeneration,
  });
  const start = await send(host, { type: "start", revision: ready.revision });
  await assert.rejects(send(third, join("Cia")), { status: 409 });
  const invalid = receipt(start);
  invalid.places[1] = invalid.places[0]!;
  await assert.rejects(
    send(host, { type: "report", receipt: invalid }),
    RoomError,
  );
  assert.equal((await send(host, sync)).pendingReports, 0);
  const saved = await checkStored();
  assert.ok(saved);
  const duplicateSeats = saved.players.map((player) => ({
    ...player,
    slot: 0,
  }));
  assert.throws(
    () =>
      parseStoredParty(
        { payload: JSON.stringify({ ...saved, players: duplicateSeats }) },
        created.code,
      ),
    /Invalid stored party/,
  );
  assert.throws(() =>
    parseStoredParty(
      { payload: JSON.stringify({ ...saved, hostId: "unknown" }) },
      created.code,
    ),
  );
});

test("a colliding code is redrawn once and an interrupted provisioning can be completed on a different gateway", async () => {
  const { send, provisions, b, checkStored } = await setup([409, 503, 410]);
  const { lobbyGeneration } = await send(guest, join("Ben"));
  const ready = await send(guest, {
    type: "ready",
    ready: true,
    lobbyGeneration,
  });
  await assert.rejects(
    send(host, { type: "start", revision: ready.revision }),
    { status: 503 },
  );
  const original = (await checkStored())?.active;
  assert.equal(original?.provisioned, false);
  const retry = await send(host, sync, b);
  assert.notEqual(retry.assignment?.attempt, original?.attempt);
  assert.equal((await checkStored())?.active?.provisioned, true);
  assert.equal(provisions.size, 1);
  assert.equal(retry.elapsedMs, 0);
});

test("only the trailing player chooses for ten seconds, then the host can continue", async () => {
  const { send, advance, checkStored } = await setup();
  const joined = await send(guest, join("Ben"));
  const { lobbyGeneration } = await send(host, {
    type: "config",
    revision: joined.revision,
    config: {
      ...config,
      trailingPicks: true,
      picks: [...config.picks, defaultPick("fuse-riders", 2)],
    },
  });
  const ready = await send(guest, {
    type: "ready",
    ready: true,
    lobbyGeneration,
  });
  const view = await send(host, { type: "start", revision: ready.revision });
  const vote = receipt(view);
  await send(host, { type: "report", receipt: vote });
  const result = await send(guest, { type: "report", receipt: vote });
  assert.equal(result.chooserUntil! - result.serverNow!, 10_000);
  assert.equal((await checkStored())?.chooserId, joined.selfId);
  const next = {
    type: "next",
    revision: result.revision,
    gameId: "fuse-riders",
  } as const;
  await assert.rejects(send(host, next), { status: 403 });
  advance(10_000);
  await assert.rejects(send(guest, next), { status: 403 });
  const game = await send(host, next);
  assert.equal(game.assignment?.pick.gameId, "fuse-riders");
  await assert.rejects(send(host, next), { status: 409 });
});

test("a lost lobby seat and TV have a grace period and never permanently block the party", async () => {
  const { send, advance, timers, checkStored } = await setup();
  await send(guest, join("Ben"));
  const tv = await send(display, join("", true));
  const waiting = send(host, { type: "sync", revision: tv.revision });
  await Promise.resolve();
  assert.equal(timers.size, 1);
  for (const finish of timers) finish();
  assert.equal((await waiting).revision, tv.revision);
  assert.equal(timers.size, 0);
  advance(50_000);
  const held = await send(host, sync);
  assert.equal(held.players.length, 2);
  assert.ok(!held.tvOnline);
  advance(72_000);
  const released = await send(host, sync);
  assert.equal(released.players.length, 1);
  assert.equal((await checkStored())?.tvId, undefined);
  await send(third, join("", true));
});

async function holdAbandonedLobby(nextHost: "returning" | "new") {
  const returning = nextHost === "returning";
  const { send, advance, checkStored, b } = await setup();
  const newcomer = "1".repeat(64);
  for (const token of [guest, third, "e".repeat(64), "f".repeat(64)])
    await send(token, join(token[0]!));
  await send(display, join("", true));
  advance(119_999);
  const tv = await send(display, sync);
  assert.equal(tv.hostId, peerId(host));
  assert.ok(tv.players.every((m) => !m.online));
  await assert.rejects(send(newcomer, join("Fran")), { status: 409 });
  advance(1);
  await assert.rejects(send(display, join("TV")), { status: 409 });
  await assert.rejects(send(newcomer, join("")), { status: 400 });
  const next = await send(returning ? host : newcomer, join("Fran"), b);
  assert.equal(next.hostId, next.selfId);
  assert.equal(next.players.length, 1);
  assert.equal(next.players[0]!.name, returning ? "Ada" : "Fran");
  assert.ok(next.players[0]!.ready);
  assert.ok(next.tvOnline);
  const stored = (await checkStored())!;
  assert.equal(stored.tvId, tv.selfId);
  assert.deepEqual(
    new Set(Object.keys(stored.seen)),
    new Set([tv.selfId, next.selfId]),
  );
  if (!returning) {
    const back = await send(host, join("Ada"));
    assert.equal(back.hostId, next.selfId);
    assert.ok(!back.players.find((p) => p.id === back.selfId)!.ready);
  }
}

test("a TV can hold an abandoned full lobby for a returning host or a new player", async () => {
  await holdAbandonedLobby("returning");
  await holdAbandonedLobby("new");
});

test("a TV cannot open an abandoned playing Cup to new players", async () => {
  const { send, advance, checkStored, created } = await setup();
  await send(display, join("", true));
  const { lobbyGeneration } = await send(guest, join("Ben"));
  const { revision } = await send(guest, {
    type: "ready",
    ready: true,
    lobbyGeneration,
  });
  const started = await send(host, { type: "start", revision });
  advance(120_000);
  const tv = await send(display, sync);
  assert.ok(tv.display);
  await assert.rejects(send(third, join("Cia")), { status: 409 });
  const stored = (await checkStored())!;
  assert.equal(stored.hostId, created.hostId);
  assert.equal(stored.active?.attempt, started.assignment!.attempt);
  assert.equal(stored.players.length, 2);
});

function partyRequests(url: string) {
  const post = (body: string) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
  const issue = async (
    { token, code }: { token: string; code: string },
    command: PartyCommand,
  ): Promise<PartySnapshot> => {
    const response = await post(JSON.stringify({ token, code, command }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    return response.json();
  };
  return { post, issue };
}

async function checkEdgeBudget(post: ReturnType<typeof partyRequests>["post"]) {
  // Ten menu actions per person can burst together. Even malformed requests
  // consume the edge budget before any database access.
  let status = 0;
  for (let i = 0; i < 120 && status !== 429; i++)
    status = (await post("bad")).status;
  assert.equal(status, 429);
}

async function checkProvisioning(
  issue: ReturnType<typeof partyRequests>["issue"],
  parked: Promise<void>,
) {
  const { code, revision } = await issue(
    { token: host, code: "" },
    {
      type: "create",
      name: "Ada",
    },
  );
  const waiting = issue({ token: host, code }, { type: "sync", revision });
  // Ensure the guest joins while the host has an outstanding HTTP poll.
  assert.equal(await Promise.race([parked, waiting]), undefined);
  const { lobbyGeneration } = await issue({ token: guest, code }, join("Ben"));
  assert.deepEqual(
    (await waiting).players.map((p) => p.name),
    ["Ada", "Ben"],
  );
  const ready = await issue(
    { token: guest, code },
    {
      type: "ready",
      ready: true,
      lobbyGeneration,
    },
  );
  const game = await issue(
    { token: host, code },
    {
      type: "start",
      revision: ready.revision,
    },
  );
  const second = await issue({ token: guest, code }, sync);
  assert.ok(game.assignment?.token);
  assert.notEqual(game.assignment.token, second.assignment?.token);
  assert.equal(game.assignment.attempt, second.assignment?.attempt);
}

test("the party HTTP route creates, resumes and provisions a real private game room", async () => {
  const now = () => 100_000;
  let onPoll!: () => void;
  const parked = new Promise<void>((resolve) => {
    onPoll = resolve;
  });
  const service = createDevRoomService({
    now,
    gameIds: partyGames.map((g) => g.id),
    log: () => {},
    httpExtension: (store, reservePartyPoll) =>
      partyHttp(new MemoryPartyDatabase(now), store, now, () => {
        const release = reservePartyPoll();
        if (release) onPoll();
        return release;
      }),
  });
  await new Promise<void>((resolve) =>
    service.server.listen(0, "127.0.0.1", resolve),
  );
  try {
    const address = service.server.address();
    assert.ok(address && typeof address !== "string");
    const url = `http://127.0.0.1:${address.port}/api/party`;
    const { post, issue } = partyRequests(url);
    assert.equal((await fetch(url)).status, 405);
    assert.equal((await post("invalid")).status, 400);
    assert.equal((await post("x".repeat(12_500))).status, 413);
    await checkProvisioning(issue, parked);
    await checkEdgeBudget(post);
  } finally {
    await service.close();
  }
});

test("creation quota is shared across gateways and recovers with the next hour", async () => {
  const { send, b, advance } = await setup();
  const create = { type: "create", name: "Ada" } as const;
  for (let i = 0; i < 30; i++) await send(host, create);
  await assert.rejects(send(host, create, b), { status: 429 });
  advance(3_600_000);
  assert.equal((await send(host, create, b)).phase, "lobby");
});

test("new gateways cannot recreate an issued round after the game room expires with a vote pending", async () => {
  const { send, advance, provisions, calls, b } = await setup();
  const { lobbyGeneration } = await send(guest, join("Ben"));
  const { revision } = await send(guest, {
    type: "ready",
    ready: true,
    lobbyGeneration,
  });
  const first = await send(host, { type: "start", revision });
  const vote = receipt(first);
  await send(host, { type: "report", receipt: vote });
  provisions.clear();
  advance(100_000);
  const resumed = await send(guest, sync, b);
  assert.equal(resumed.pendingReports, 1);
  assert.equal(resumed.assignment?.attempt, vote.attempt);
  assert.equal(calls(), 1);
  assert.equal(provisions.size, 0);
  const replay = await send(guest, { type: "retry", attempt: vote.attempt }, b);
  assert.notEqual(replay.assignment?.attempt, vote.attempt);
  assert.equal(replay.pendingReports, 0);
  assert.equal(provisions.size, 1);
});

test("saved settings clear earlier home claims and reject late choices without rejecting concurrent players", async () => {
  const { send } = await setup();
  const joined = await send(guest, join("Ben"));
  const home = { ...config, homePicks: true };
  const { lobbyGeneration } = await send(host, {
    type: "config",
    revision: joined.revision,
    config: home,
  });
  const choices = [host, guest].map((token, i) =>
    send(token, { type: "home", lobbyGeneration, pick: home.picks[i]! }),
  );
  await Promise.all(choices);
  const before = await send(host, sync);
  assert.ok(before.players.every((m) => m.home));
  const loaded = await send(host, {
    type: "config",
    config: home,
    revision: before.revision,
    clearHomes: true,
  });
  assert.ok(loaded.players.every((m) => !m.home));
  assert.ok(loaded.lobbyGeneration > lobbyGeneration);
  await assert.rejects(
    send(guest, { type: "home", lobbyGeneration, pick: home.picks[1]! }),
    { status: 409 },
  );
});

test("unknown codes and nonmembers spend a separate shared miss budget, unsupported commands never access a party", async () => {
  const { a, b, send, created } = await setup();
  for (let i = 0; i < 30; i++) {
    const code = i % 2 ? "ZZZZZZ" : created.code;
    await assert.rejects(
      a.run({ code, token: guest, command: sync }, "unknown"),
      { status: i % 2 ? 404 : 403 },
    );
  }
  await assert.rejects(
    b.run({ code: "ZZZZZZ", token: guest, command: sync }, "unknown"),
    { status: 429 },
  );
  await assert.rejects(
    b.run(
      { code: "ZZZZZZ", token: guest, command: { type: "unsupported" } },
      "unknown",
    ),
    { status: 400 },
  );
  assert.equal(
    (await a.run({ code: created.code, token: host, command: sync }, "unknown"))
      .hostId,
    created.hostId,
  );
  assert.equal((await send(guest, join("Ben"), b)).players.length, 2);
});

test("one waiting sync per member, six per address, twelve per gateway, and disconnect releases the reservation", async () => {
  const { a, created, reserved, timers } = await setup();
  const controller = new AbortController();
  const poll = (s: PartySnapshot, address: string) =>
    a.run(
      {
        token: host,
        code: s.code,
        command: { type: "sync", revision: s.revision },
      },
      address,
      controller.signal,
    );
  const responses = [poll(created, "a")];
  await poll(created, "a");
  assert.equal(reserved(), 1);
  for (let i = 1; i < 14; i++) {
    const fresh = await a.run(
      { token: host, command: { type: "create", name: "Ada" } },
      "a",
    );
    const address = i <= 6 ? "a" : i <= 12 ? "b" : "c";
    if (i === 6 || i === 13) await poll(fresh, address);
    else responses.push(poll(fresh, address));
  }
  assert.equal(reserved(), 12);
  assert.equal(timers.size, 12);
  controller.abort();
  await Promise.all(responses);
  assert.equal(reserved(), 0);
  assert.equal(timers.size, 0);
});

test("saturated socket capacity returns a short poll without holding an HTTP slot", async () => {
  const { send, created, timers, reserved } = await setup([], 0);
  const view = await send(host, { type: "sync", revision: created.revision });
  assert.equal(view.revision, created.revision);
  assert.equal(reserved(), 0);
  assert.equal(timers.size, 0);
});

test("a short-handed group cannot lower the frozen quorum, and rotation keeps party IDs", async () => {
  const { send, advance } = await setup();
  await send(guest, join("Ben"));
  await send(third, join("Cia"));
  const joined = await send(display, join("Dee"));
  const picks = [
    { ...defaultPick("fuseball", 4), rounds: 3 },
    config.picks[1]!,
  ];
  const { lobbyGeneration } = await send(host, {
    type: "config",
    config: { ...config, picks },
    revision: joined.revision,
  });
  for (const id of [guest, third, display])
    await send(id, { type: "ready", ready: true, lobbyGeneration });
  const { revision } = await send(host, sync);
  const first = await send(host, { type: "start", revision });
  const vote = receipt(first);
  advance(40_000);
  await send(host, { type: "report", receipt: vote });
  const held = await send(guest, { type: "report", receipt: vote });
  assert.equal(held.pendingReports, 2);
  assert.equal(held.assignment!.attempt, first.assignment!.attempt);
  const second = await send(third, { type: "report", receipt: vote });
  assert.equal(second.assignment!.round, 2);
  assert.equal(second.assignment!.seats.length, 4);
  assert.notEqual(
    second.assignment!.seats[2]!.id,
    first.assignment!.seats[2]!.id,
  );
  assert.deepEqual(
    second.players.map((p) => p.id),
    first.players.map((p) => p.id),
  );
});
