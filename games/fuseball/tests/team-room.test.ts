import test from "node:test";
import assert from "node:assert/strict";
import { ACTION, BOT, JOIN, type StreamEntries } from "fuse-netcode";
import { MAP_IDS, TARGET, TEAM_MAP_IDS } from "../src/engine/index.js";
import {
  SIDE,
  createRoom,
  decode,
  encode,
  foldTick,
  hash,
  parseSettings,
  settingsFor,
  view,
  type Entry,
  type Room,
  type Settings,
} from "../src/online/game.js";
import { matchResult } from "../src/online/result.js";
import { partyResult, partySettings } from "../src/app/party.js";
import { validFuseballField } from "../src/platform.js";
import { MAP_ORDER, present } from "../src/app/presenter.js";
import { ballInGoal } from "./fixtures/teams.js";
// ---- the room ----
let seq = 0;
type Bodies = Record<string, readonly unknown[][]>;
function fold(room: Room, bodies: Bodies = {}): void {
  const tick = room.tick + 1,
    streams = new Map<string, StreamEntries<Entry>>();
  for (const [id, list] of Object.entries(bodies))
    streams.set(id, {
      generation: 1,
      entries: list.map((body) => [++seq, tick, ...body] as Entry),
    });
  foldTick(room, "a", streams);
}
const TEAMS: Settings = {
  display: false,
  mapId: "mainframe",
  seed: 0,
  size: 2,
};

test("settings tie the size to the arena: teams on team arenas, a duel everywhere else", () => {
  assert.deepEqual(parseSettings(TEAMS), TEAMS);
  assert.ok(parseSettings({ ...TEAMS, size: 3 }));
  for (const bad of [
    { ...TEAMS, size: 1 },
    { ...TEAMS, size: 4 },
    { ...TEAMS, size: 0 },
    { ...TEAMS, size: 2.5 },
    { ...TEAMS, size: "2" },
    { ...TEAMS, mapId: "gridlock" },
    { ...TEAMS, mapId: "random", seed: 3 },
    { display: false, mapId: "mainframe", seed: 0 },
  ])
    assert.equal(parseSettings(bad), undefined, JSON.stringify(bad));
  // Changing the mode keeps an arena that suits it and otherwise takes the mode's first.
  const duel: Settings = { display: true, mapId: "random", seed: 9, size: 1 };
  assert.deepEqual(settingsFor(duel, 3), {
    display: true,
    mapId: TEAM_MAP_IDS[0],
    seed: 0,
    size: 3,
  });
  assert.deepEqual(settingsFor({ ...TEAMS, mapId: "uplink" }, 3), {
    ...TEAMS,
    mapId: "uplink",
    size: 3,
  });
  assert.deepEqual(settingsFor({ ...TEAMS, mapId: "uplink" }, 1), {
    display: false,
    mapId: MAP_IDS[0],
    seed: 0,
    size: 1,
  });
  assert.deepEqual(settingsFor(duel, 1), duel);
  for (const size of [1, 2, 3])
    assert.ok(parseSettings(settingsFor(duel, size)), `size ${size}`);
});

test("a team match seats by side, fills the empty places with bots and grows to seat everybody", () => {
  const room = createRoom("m0", TEAMS);
  // Ada and Cy on the left (seats 0 and 2); nobody on the right.
  fold(room, {
    a: [
      [JOIN, "a", "Ada", 0, "robot", 1],
      [JOIN, "c", "Cy", 2, "cat", 1],
    ],
  });
  fold(room, { a: [[ACTION, "start", "m1"]] });
  assert.equal(room.stage, "running");
  assert.deepEqual(
    room.world!.riders.map((rider) => [rider.id, rider.slot]),
    [
      ["a", 0],
      ["bot:1", 1],
      ["c", 0],
      ["bot:2", 1],
    ],
  );
  assert.deepEqual(
    room.roster.map((entrant) => [entrant.name, entrant.slot, entrant.bot]),
    [
      ["Ada", 0, false],
      ["Volta", 1, true],
      ["Cy", 0, false],
      ["Ohm", 1, true],
    ],
  );
  assert.equal(room.play.size, 2);
  assert.equal(room.settings.size, 2, "the lobby's choice is its own");
  const copy = decode(encode(room), room.tick);
  assert.ok(copy);
  assert.equal(hash(copy), hash(room));

  // A fifth seat makes it a 3v3, whatever the lobby said.
  const big = createRoom("m0", TEAMS);
  fold(big, {
    a: [
      [JOIN, "a", "Ada", 0, "robot", 1],
      [JOIN, "e", "Eve", 4, "cat", 1],
      [BOT, "add", "bot:7", "Fizz", 1],
    ],
  });
  fold(big, { a: [[ACTION, "start", "m1"]] });
  assert.equal(big.play.size, 3);
  assert.deepEqual(
    big.world!.riders.map((rider) => rider.id),
    ["a", "bot:7", "bot:1", "bot:2", "e", "bot:3"],
  );
  assert.ok(decode(encode(big), big.tick));
  // The checkpoint ties the world's size to the match's.
  const fields = encode(big);
  (fields[4] as Settings).size = 2;
  assert.equal(decode(fields, big.tick), undefined);
});

test("in the lobby a seat changes sides to the other side's lowest free place, and nowhere when it is full", () => {
  const room = createRoom("m0", TEAMS);
  fold(room, {
    a: [
      [JOIN, "a", "Ada", 0, "robot", 1],
      [JOIN, "b", "Bo", 1, "cat", 1],
    ],
  });
  fold(room, { b: [[SIDE, "m0"]] });
  assert.equal(room.seats.get("b")!.slot, 2, "Bo joins Ada's side");
  fold(room, { b: [[SIDE, "m0"]] });
  assert.equal(room.seats.get("b")!.slot, 1, "and back");
  fold(room, { b: [[SIDE, "other-match"]] });
  assert.equal(room.seats.get("b")!.slot, 1, "an entry for another match");
  fold(room, {
    a: [
      [BOT, "add", "bot:1", "Fizz", 2],
      [BOT, "add", "bot:2", "Volta", 4],
    ],
  });
  fold(room, { b: [[SIDE, "m0"]] });
  assert.equal(room.seats.get("b")!.slot, 1, "the left side is full");
  assert.ok(decode(encode(room), room.tick));
  // Not once the match is on.
  fold(room, { a: [[ACTION, "start", "m1"]] });
  fold(room, { a: [[SIDE, "m1"]] });
  assert.equal(room.seats.get("a")!.slot, 0);
});

test("a duel with more than two seated plays the two lowest seats; the rest watch", () => {
  const room = createRoom("m0", {
    display: false,
    mapId: "halo",
    seed: 0,
    size: 1,
  });
  fold(room, {
    a: [
      [JOIN, "a", "Ada", 0, "robot", 1],
      [JOIN, "c", "Cy", 2, "cat", 1],
      [JOIN, "d", "Di", 3, "cat", 1],
    ],
  });
  fold(room, { a: [[ACTION, "start", "m1"]] });
  assert.deepEqual(
    room.world!.riders.map((rider) => rider.id),
    ["a", "c"],
  );
  const model = present(view(room), {
    me: "d",
    host: false,
    solo: false,
    display: false,
  });
  assert.equal(model.riding, false);
  assert.equal(model.localIndex, -1);
  assert.equal(model.note, "You ride in the next match");
});

test("party doubles score both teammates once after the final goal", () => {
  assert.equal(
    parseSettings(partySettings(2, "standard", false))?.mapId,
    "gridlock",
  );
  assert.equal(
    parseSettings(partySettings(2, "alternate", false))?.mapId,
    "downlink",
  );
  assert.deepEqual(parseSettings(partySettings(4, "standard", false)), TEAMS);
  const settings = partySettings(4, "alternate", true);
  assert.deepEqual(parseSettings(settings), {
    ...TEAMS,
    display: true,
    mapId: "backbone",
  });
  const room = createRoom("m0", settings);
  fold(room, {
    a: [
      [JOIN, "a", "Ada", 0, "robot", 1],
      [JOIN, "b", "Bo", 1, "cat", 1],
      [JOIN, "c", "Cy", 2, "robot", 1],
      [JOIN, "d", "Di", 3, "cat", 1],
      [ACTION, "start", "m1"],
    ],
  });
  assert.equal(room.stage, "running");
  for (let point = 0; point < TARGET; point++) {
    while (room.world!.phase !== "play") fold(room);
    assert.equal(partyResult(view(room)), undefined);
    ballInGoal(room.world!, 1);
    fold(room);
  }
  while (room.stage === "running") fold(room);
  const result = partyResult(view(room))!;
  assert.deepEqual(result.places, [
    { id: "a", place: 3 },
    { id: "b", place: 1 },
    { id: "c", place: 3 },
    { id: "d", place: 1 },
  ]);
  assert.ok(
    result.elapsedMs > 0 && result.elapsedMs < 1000,
    "exclude countdowns and goal pauses",
  );
});

test("a team result places each side as one, and the service's field check accepts it", () => {
  const room = createRoom("m0", { ...TEAMS, size: 3 });
  fold(room, {
    a: [
      [JOIN, "a", "Ada", 0, "robot", 1],
      [JOIN, "b", "Bo", 1, "cat", 1],
    ],
  });
  fold(room, { a: [[ACTION, "start", "m1"]] });
  const world = room.world!;
  for (let point = 0; point < TARGET; point++) {
    while (world.phase !== "play") fold(room);
    world.ball.touch = point === 0 ? 3 : 2;
    ballInGoal(world, 0);
    fold(room);
  }
  while (room.stage === "running") fold(room);
  assert.equal(room.stage, "over");
  assert.deepEqual(
    [room.decided!.winner, room.decided!.side, room.decided!.finishers],
    ["a", 0, ["a", "b"]],
  );
  const result = matchResult(room)!;
  assert.equal(result.winnerId, "a");
  assert.deepEqual(
    result.players.map((p) => [
      p.slot,
      p.matchPlacement,
      p.roundWins,
      p.matchScoreUnits,
      p.goals,
      p.ownGoals,
    ]),
    [
      [0, 1, 1, 3, 0, 0],
      [1, 2, 0, 0, 0, 0],
      [2, 1, 1, 3, 2, 0],
      [3, 2, 0, 0, 0, 1],
      [4, 1, 1, 3, 0, 0],
      [5, 2, 0, 0, 0, 0],
    ],
  );
  assert.ok(validFuseballField(result.players));
  assert.ok(decode(encode(room), room.tick));

  const seen = view(room);
  assert.equal(seen.winnerSide, 0);
  const mine = present(seen, {
      me: "a",
      host: true,
      solo: false,
      display: false,
    }),
    theirs = present(seen, {
      me: "b",
      host: false,
      solo: false,
      display: false,
    });
  assert.equal(mine.result?.title, "YOU WIN!");
  assert.equal(theirs.result?.title, "CYAN WINS");
  assert.equal(mine.result?.score, "Cyan 3 – 0 Magenta");
  assert.deepEqual(
    mine.result?.rows.map((row) => [row.teamName, row.place]),
    [
      ["Cyan", 1],
      ["Cyan", 1],
      ["Cyan", 1],
      ["Magenta", 2],
      ["Magenta", 2],
      ["Magenta", 2],
    ],
  );
  assert.equal(mine.names, undefined, "the banner names the colour");
});

test("the lobby offers the modes, the mode's arenas and a change of sides", () => {
  const room = createRoom("m0", TEAMS);
  fold(room, {
    a: [
      [JOIN, "a", "Ada", 0, "robot", 1],
      [JOIN, "b", "Bo", 2, "cat", 1],
    ],
  });
  const model = present(view(room), {
    me: "b",
    host: false,
    solo: false,
    display: false,
  });
  assert.deepEqual(
    model.lobby.modes.map((mode) => [mode.size, mode.selected]),
    [
      [1, false],
      [2, true],
      [3, false],
    ],
  );
  assert.deepEqual(
    model.lobby.maps.map((map) => map.id),
    [...TEAM_MAP_IDS],
  );
  assert.ok(model.lobby.maps.every((map) => map.blurb.length > 10));
  assert.deepEqual(
    model.lobby.members.map((member) => [member.name, member.side]),
    [
      ["Ada", 0],
      ["Bo", 0],
    ],
  );
  assert.equal(model.lobby.canSwitch, true);
  assert.equal(model.lobby.canStart, true);
  room.settings = { display: false, mapId: "gridlock", seed: 0, size: 1 };
  const duel = present(view(room), {
    me: "b",
    host: false,
    solo: false,
    display: false,
  });
  assert.equal(duel.lobby.canSwitch, false, "a duel has no sides to change");
  assert.deepEqual(
    duel.lobby.maps.map((map) => map.id),
    [...MAP_ORDER],
  );
});

test("a duel seats people before bots, and a duel's lobby has no change of sides", () => {
  const room = createRoom("m0", {
    display: false,
    mapId: "halo",
    seed: 0,
    size: 1,
  });
  fold(room, {
    a: [
      [BOT, "add", "bot:1", "Fizz", 0],
      [BOT, "add", "bot:2", "Volta", 1],
      [JOIN, "a", "Ada", 2, "robot", 1],
    ],
  });
  fold(room, { a: [[SIDE, "m0"]] });
  assert.equal(room.seats.get("a")!.slot, 2, "no sides to change in a duel");
  fold(room, { a: [[ACTION, "start", "m1"]] });
  assert.deepEqual(
    room.world!.riders.map((rider) => rider.id),
    ["bot:1", "a"],
    "Ada rides, though two bots sit lower",
  );
});
