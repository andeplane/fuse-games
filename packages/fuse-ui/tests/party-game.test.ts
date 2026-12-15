import assert from "node:assert/strict";
import test from "node:test";
import { validRoomCode } from "fuse-network-fe";
import {
  createPartyGame,
  partyGameSession,
  partyRoomSession,
  partyTeamResult,
  type PartyAssignment,
  type PartyFrame,
  type PartyGameMessage,
  type PartyGameRuntime,
} from "../src/party-game.js";
import { keys, sessionFor } from "../src/room-session.js";
import { createMemoryStorage } from "../src/safe-storage.js";

const game = "fuse-freight";
const code = "ABC123";
const origin = "https://games.example";
const search = "?party=1&room=abc123&mute";
const host = {
  id: "a".repeat(24),
  name: "Blue",
  peerId: "1".repeat(24),
  slot: 0,
};
const guest = {
  id: "b".repeat(24),
  name: "Red",
  peerId: "2".repeat(24),
  slot: 1,
};
const displayPeerId = "3".repeat(24);
const assignment: PartyAssignment = {
  attempt: "4".repeat(32),
  code,
  token: "5".repeat(64),
  host: true,
  display: false,
  shared: false,
  round: 1,
  pick: { gameId: game, rounds: 5, minutes: 0, preset: "standard" },
  seats: [host, guest],
};

function frame(value: unknown, query = search): PartyFrame {
  return {
    location: { origin, search: query },
    parent: { location: { origin }, __fusePartyAssignment: value },
  };
}

test("only the matching same-origin frame receives the scoped credential", () => {
  assert.equal(partyGameSession(game), undefined);
  const child = frame(assignment);
  assert.equal(partyGameSession(game, child), assignment);
  assert.equal(partyGameSession("fuse-surge", child), undefined);
  assert.equal(partyGameSession(game, { ...child, parent: child }), undefined);
  const top: PartyFrame = {
    location: child.location,
    get parent() {
      return this;
    },
  };
  assert.equal(partyGameSession(game, top), undefined);
  assert.equal(
    partyGameSession(game, {
      ...child,
      parent: {
        ...child.parent,
        location: { origin: "https://elsewhere.example" },
      },
    }),
    undefined,
  );
  assert.equal(
    partyGameSession(game, {
      ...child,
      parent: {
        get location(): never {
          throw new Error("Access denied");
        },
      },
    }),
    undefined,
  );
  for (const query of [
    "?room=ABC123",
    "?party=1",
    "?room=DEF456&party=1",
    search + "&solo=1",
  ]) {
    assert.equal(partyGameSession(game, frame(assignment, query)), undefined);
  }
  for (const invalid of [
    null,
    { ...assignment, seats: [host] },
    { ...assignment, seats: [host, { ...guest, slot: 0 }] },
    { ...assignment, seats: [host, { ...guest, peerId: host.peerId }] },
    { ...assignment, seats: [host, { ...guest, id: host.id }] },
    { ...assignment, seats: [host, { ...guest, name: " " }] },
    { ...assignment, pick: { ...assignment.pick, preset: "unknown" } },
    { ...assignment, shared: true },
    { ...assignment, shared: true, displayPeerId: host.peerId },
    { ...assignment, display: true },
    { ...assignment, attempt: "" },
    { ...assignment, token: "short" },
    { ...assignment, round: 0 },
  ])
    assert.equal(partyGameSession(game, frame(invalid)), undefined);
  assert.equal(createPartyGame(undefined), undefined);
});

test("party roles override stored host, guest and TV identities without replacing them", () => {
  const storage = createMemoryStorage();
  const names = keys(game);
  storage.setItem(names.host(code), "stored-host");
  storage.setItem(names.peer(code), "stored-guest");
  const secret = (): never => assert.fail("no secret should be generated");
  for (const role of ["host", "joiner", "display"]) {
    const display = role === "display";
    const member = {
      ...assignment,
      host: role === "host",
      display,
      shared: true,
      displayPeerId,
    };
    const child = frame(member, search + (display ? "&display=1" : ""));
    const session = sessionFor(
      child.location.search,
      storage,
      game,
      validRoomCode,
      secret,
      child,
    );
    assert.deepEqual(session, {
      kind: "room",
      code,
      role,
      token: member.token,
    });
    assert.deepEqual(partyRoomSession(member), session);
  }
  assert.deepEqual(
    sessionFor(search, storage, game, validRoomCode, secret, frame(null)),
    { kind: "invalid", code },
  );
  assert.deepEqual(
    sessionFor(
      "?room=ABC123",
      storage,
      game,
      validRoomCode,
      secret,
      frame(assignment),
    ),
    { kind: "room", code, role: "host", token: "stored-host" },
  );
  assert.equal(storage.getItem(names.peer(code)), "stored-guest");
});

type Status = ReturnType<PartyGameRuntime["partyStatus"]>;
type Command = Parameters<PartyGameRuntime["command"]>[0];
const seated = assignment.seats.map(({ peerId, slot }) => ({
  id: peerId,
  slot,
  connected: true,
  bot: false,
}));

function fixture(a: PartyAssignment = assignment) {
  const commands: Command[] = [];
  const messages: PartyGameMessage[] = [];
  const status: Status = {
    stage: "lobby",
    self: host.peerId,
    tick: 0,
    seats: [],
  };
  const runtime = {
    managing: a.host,
    get partyStage() {
      return status.stage;
    },
    command(command: Command) {
      commands.push(command);
      return true;
    },
    partyStatus(display?: string) {
      assert.equal(display, a.displayPeerId);
      return status;
    },
  } satisfies PartyGameRuntime;
  const driver = createPartyGame(a, (message) => messages.push(message))!;
  return { commands, messages, status, runtime, driver };
}

test("a guest asks for their own seat and retries dropped requests, never starts", () => {
  const { commands, driver, status, runtime } = fixture({
    ...assignment,
    host: false,
  });
  runtime.managing = false;
  status.self = "";
  driver.tick(runtime);
  status.self = guest.peerId;
  status.stage = "waiting";
  driver.tick(runtime);
  assert.equal(commands.length, 0);
  status.stage = "lobby";
  driver.tick(runtime);
  driver.tick(runtime);
  assert.deepEqual(commands, [
    { type: "join", name: guest.name, slot: guest.slot },
  ]);
  status.tick = 40;
  driver.tick(runtime);
  assert.equal(commands.length, 2);
  status.seats = seated;
  status.tick = 80;
  driver.tick(runtime);
  assert.equal(commands.length, 2);
});

test("start waits for applied connected players, game readiness and the assigned TV", () => {
  const { commands, messages, driver, status, runtime } = fixture({
    ...assignment,
    shared: true,
    displayPeerId,
  });
  status.seats = [seated[0]!, { ...seated[1]!, watcher: true }];
  status.displayReady = true;
  driver.tick(runtime);
  status.seats = [seated[0]!, { ...seated[1]!, connected: false }];
  driver.tick(runtime);
  status.seats = seated;
  status.displayReady = false;
  driver.tick(runtime);
  status.canStart = false;
  status.displayReady = true;
  driver.tick(runtime);
  assert.equal(commands.length, 0);
  status.canStart = true;
  driver.tick(runtime);
  driver.tick(runtime);
  assert.deepEqual(commands, [{ type: "action", action: "start" }]);
  assert.equal(messages.length, 0);
  status.tick = 40;
  driver.tick(runtime);
  assert.equal(commands.length, 2);
  status.stage = "running";
  driver.tick(runtime);
  driver.tick(runtime);
  assert.deepEqual(messages, [
    { type: "fuse-party-running", attempt: assignment.attempt },
  ]);
});

test("a rolled back start reclaims the seat and clears recovery on each restart", () => {
  const { commands, messages, driver, status, runtime } = fixture();
  status.tick = 100;
  driver.tick(runtime);
  status.seats = seated;
  driver.tick(runtime);
  status.stage = "running";
  driver.tick(runtime);
  for (let i = 0; i < 2; i++) {
    status.stage = "lobby";
    status.tick = 0;
    status.seats = [];
    driver.tick(runtime);
    driver.tick(runtime);
    status.seats = seated;
    driver.tick(runtime);
    driver.tick(runtime);
    status.stage = "running";
    driver.tick(runtime);
    driver.tick(runtime);
  }
  const start = [
    { type: "join", name: host.name, slot: host.slot },
    { type: "action", action: "start" },
  ];
  assert.deepEqual(commands, [...start, ...start, ...start]);
  assert.deepEqual(
    messages.map((m) => m.type),
    [
      "fuse-party-running",
      "fuse-party-error",
      "fuse-party-running",
      "fuse-party-error",
      "fuse-party-running",
    ],
  );
});

test("a conflicting roster cannot start, and never floods the parent with errors", () => {
  const { commands, messages, driver, status, runtime } = fixture();
  status.seats = [seated[0]!, { ...seated[1]!, bot: true }];
  driver.tick(runtime);
  status.seats = [seated[0]!, { ...seated[1]!, slot: 0 }];
  driver.tick(runtime);
  assert.equal(commands.length, 0);
  assert.equal(messages.length, 1);
  assert.equal(messages[0]?.type, "fuse-party-error");
});

const result = {
  elapsedMs: 54_000,
  places: [
    { id: guest.peerId, place: 1 },
    { id: host.peerId, place: 2 },
  ],
};
test("swapped TV and player identities cannot claim a seat or score before reconnecting", () => {
  for (const display of [true, false]) {
    const { commands, messages, driver, status, runtime } = fixture({
      ...assignment,
      shared: true,
      displayPeerId,
      display,
      host: !display,
    });
    status.self = display ? host.peerId : displayPeerId;
    driver.tick(runtime);
    status.stage = "over";
    driver.tick(runtime, result);
    assert.deepEqual(commands, []);
    assert.deepEqual(messages, [
      {
        type: "fuse-party-error",
        attempt: assignment.attempt,
        message: "This device is not assigned to the round.",
      },
    ]);
    status.self = display ? displayPeerId : host.peerId;
    driver.tick(runtime, result);
    assert.deepEqual(
      messages.slice(1).map((message) => message.type),
      display
        ? ["fuse-party-running"]
        : ["fuse-party-running", "fuse-party-result"],
    );
  }
});

test("a shared display announces play without joining, starting or voting", () => {
  const { commands, messages, driver, status, runtime } = fixture({
    ...assignment,
    shared: true,
    displayPeerId,
    host: false,
    display: true,
  });
  status.self = displayPeerId;
  status.seats = seated;
  driver.tick(runtime);
  status.stage = "running";
  driver.tick(runtime);
  status.stage = "lobby";
  driver.tick(runtime);
  status.stage = "running";
  driver.tick(runtime);
  status.stage = "over";
  driver.tick(runtime, result);
  assert.equal(commands.length, 0);
  assert.deepEqual(messages, [
    { type: "fuse-party-running", attempt: assignment.attempt },
    {
      type: "fuse-party-error",
      attempt: assignment.attempt,
      message: "Reconnecting to the round…",
    },
    { type: "fuse-party-running", attempt: assignment.attempt },
  ]);
});

test("confirmed finish even on reconnect reports exactly one scoped receipt with party ids", () => {
  const { messages, driver, status, runtime } = fixture();
  status.stage = "between";
  driver.tick(runtime, result);
  status.stage = "over";
  driver.tick(runtime, result);
  driver.error("late close");
  assert.deepEqual(messages, [
    { type: "fuse-party-running", attempt: assignment.attempt },
    {
      type: "fuse-party-result",
      receipt: {
        attempt: assignment.attempt,
        elapsedMs: 54_000,
        places: [
          { id: host.id, place: 2 },
          { id: guest.id, place: 1 },
        ],
      },
    },
  ]);
});

test("incomplete, duplicated and impossible results are rejected before a valid draw", () => {
  const { messages, driver, status, runtime } = fixture();
  status.stage = "over";
  for (const bad of [
    { ...result, elapsedMs: NaN },
    { ...result, elapsedMs: 0 },
    { ...result, places: [result.places[0]!] },
    { ...result, places: [result.places[0]!, result.places[0]!] },
    { ...result, places: [result.places[0]!, { id: host.peerId, place: 3 }] },
    { ...result, places: result.places.map(({ id }) => ({ id, place: 2 })) },
  ])
    driver.tick(runtime, bad);
  assert.deepEqual(
    messages.map((m) => m.type),
    ["fuse-party-running", "fuse-party-error"],
  );
  const draw = partyTeamResult(
    1_000,
    seated.map(({ id }) => ({ id, won: false })),
  );
  driver.tick(runtime, draw);
  assert.deepEqual(messages.at(-1), {
    type: "fuse-party-result",
    receipt: {
      attempt: assignment.attempt,
      elapsedMs: 1_000,
      places: [
        { id: host.id, place: 1 },
        { id: guest.id, place: 1 },
      ],
    },
  });
});

test("team wins give tied places independent of the number of winning players", () => {
  const places = partyTeamResult(1000, [
    { id: "A", won: true },
    { id: "B", won: false },
    { id: "C", won: true },
    { id: "D", won: false },
  ]).places;
  assert.deepEqual(
    places.map((p) => p.place),
    [1, 3, 1, 3],
  );
});
