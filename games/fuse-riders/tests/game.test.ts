import { pickupPacing } from "../src/engine/power-progression.js";
import assert from "node:assert/strict";
import test from "node:test";
import { POINT_UNIT } from "../src/engine/leaderboard.ts";
import { defaultRoomSettings } from "../src/engine/room-settings.ts";
import {
  MAX_PLAYERS,
  COUNTDOWN_TICKS,
  INITIAL_BOUNDARY_INSET,
  OVERTIME_INSET_PER_TICK,
  OVERTIME_START_TICK,
  ROUND_DRAW_TICK,
  RIDER_COLORS,
  BOTS_ONLY_MAX_STEPS_PER_TICK,
  BOTS_ONLY_STEPS_PER_TICK,
  botsOnlySteps,
  stepsPerTick,
} from "../src/engine/tuning.ts";
import {
  addPlayer,
  createGame,
  eliminatePlayer,
  removePlayer,
  resetMatch,
  setPlayerConnected,
  startMatch,
  startNextRound,
  step,
} from "../src/engine/game.ts";
import { toView } from "../src/engine/view.ts";
import { type GameState } from "../src/engine/state.ts";
import { classicSettings } from "./fixtures/classic-settings.ts";
import {
  gameWithPlayers,
  enterPlaying,
  inputs,
} from "./fixtures/match-state.ts";

test("spawns two through five players evenly on a circle with clockwise tangent headings", () => {
  for (let count = 2; count <= 5; count += 1) {
    const state = gameWithPlayers(count);
    startMatch(state);
    const spawnIndex = (player: { x: number; y: number }) =>
      (Math.atan2(player.y - state.height / 2, player.x - state.width / 2) +
        Math.PI / 2 +
        Math.PI * 2) %
      (Math.PI * 2);
    const players = [...state.players.values()].sort(
      (a, b) => spawnIndex(a) - spawnIndex(b),
    );
    const expectedRadius = 0.28 * Math.min(state.width, state.height);
    players.forEach((player, index) => {
      const radial = Math.atan2(
        player.y - state.height / 2,
        player.x - state.width / 2,
      );
      assert.ok(
        Math.abs(
          Math.hypot(player.x - state.width / 2, player.y - state.height / 2) -
            expectedRadius,
        ) < 1e-8,
      );
      const expectedSpawn = -Math.PI / 2 + (index * Math.PI * 2) / count;
      assert.ok(
        Math.abs(
          Math.atan2(
            Math.sin(radial - expectedSpawn),
            Math.cos(radial - expectedSpawn),
          ),
        ) < 1e-8,
      );
      assert.ok(
        Math.abs(
          Math.atan2(
            Math.sin(player.angle - expectedSpawn - Math.PI / 2),
            Math.cos(player.angle - expectedSpawn - Math.PI / 2),
          ),
        ) < 1e-8,
      );
    });
  }
});

function riderIdentities(state: GameState) {
  return [...state.players.values()].map(({ id, slot, color, name }) => ({
    id,
    slot,
    color,
    name,
  }));
}
const spawnPoses = (state: GameState) =>
  [...state.players.values()]
    .sort((a, b) => a.slot - b.slot)
    .map(({ id, x, y, angle }) => ({ id, x, y, angle }));
function neighborClockwise(first: GameState, count: number) {
  const order = [...first.players.values()].sort(
    (a, b) =>
      Math.atan2(a.y - first.height / 2, a.x - first.width / 2) -
      Math.atan2(b.y - first.height / 2, b.x - first.width / 2),
  );
  const riderIndex = order.findIndex(({ id }) => id === "p0");
  return order[(riderIndex + 1) % count]!.id;
}
function playDraw(state: GameState, round: number) {
  for (const player of state.players.values())
    eliminatePlayer(state, player.id);
  while (state.phase === "countdown" || state.phase === "playing")
    step(state, new Map());
  while (state.tick < state.phaseEndsAtTick!) step(state, new Map());
  if (state.phase === "matchOver") resetMatch(state, `rematch-${round}`);
  else startNextRound(state);
}
function verifyShuffle(count: number) {
  const first = gameWithPlayers(count, "spawn-shuffle", 353);
  const second = gameWithPlayers(count, "spawn-shuffle", 353);
  // Map insertion order must not influence the RNG-to-rider assignment.
  second.players = new Map([...second.players].reverse());
  const identities = riderIdentities(first);
  const arrangements = new Set<string>();
  const neighbors = new Set<string>();
  startMatch(first);
  startMatch(second);
  for (let round = 0; round < 12; round += 1) {
    assert.deepEqual(spawnPoses(first), spawnPoses(second));
    assert.equal(first.randomState, second.randomState);
    assert.deepEqual(riderIdentities(first), identities);
    arrangements.add(JSON.stringify(spawnPoses(first)));
    neighbors.add(neighborClockwise(first, count));
    // Draw each round through the public API, also covering rematches.
    playDraw(first, round);
    playDraw(second, round);
  }
  assert.ok(arrangements.size > 1, "rounds must not retain slot-based spawns");
  if (count > 2)
    assert.ok(
      neighbors.size > 1,
      "shuffle must change neighbors, not just rotate",
    );
}
test("round spawns shuffle neighbors deterministically without changing identity", () => {
  for (let count = 2; count <= 5; count++) verifyShuffle(count);
});

test("spawn shuffling uses the match seed and excludes disconnected riders", () => {
  const arrangements = new Set<string>();
  for (let seed = 1; seed <= 12; seed += 1) {
    const state = gameWithPlayers(5, "seeded-spawns", seed);
    setPlayerConnected(state, "p2", false);
    startMatch(state);
    assert.equal(state.players.get("p2")!.alive, false);
    assert.equal(state.roundParticipants.has("p2"), false);
    const living = [...state.players.values()].filter(({ alive }) => alive);
    assert.equal(living.length, 4);
    assert.equal(new Set(living.map(({ x, y }) => `${x},${y}`)).size, 4);
    arrangements.add(
      JSON.stringify(living.map(({ id, x, y }) => ({ id, x, y }))),
    );
  }
  assert.ok(
    arrangements.size > 1,
    "different seeds must affect spawn assignment",
  );
});

test("replaying the same accepted inputs produces the same snapshots and events", () => {
  const first = gameWithPlayers(3, "same");
  const second = gameWithPlayers(3, "same");
  startMatch(first);
  startMatch(second);
  for (let tick = 0; tick < 150; tick += 1) {
    const current = inputs(
      ["p0", { left: tick % 24 < 7, bomb: tick === 70 }],
      ["p1", { right: tick % 31 < 5, bomb: tick === 80 }],
      ["p2", { left: tick % 40 > 34 }],
    );
    assert.deepEqual(step(first, current), step(second, current));
  }
  assert.deepEqual(toView(first), toView(second));
  assert.deepEqual(first.moments, second.moments);
});

test("points score once, five rounds end the default match, and rematch resets match points and scope", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  for (let win = 1; win <= 5; win += 1) {
    eliminatePlayer(state, "p1");
    const result = step(state, new Map());
    assert.equal(state.players.get("p0")!.roundWins, win);
    assert.equal(
      result.events.filter((event) => event.type === "roundEnded").length,
      1,
    );
    if (win < 5) {
      assert.equal(state.phase, "roundOver");
      state.tick = state.phaseEndsAtTick!;
      startNextRound(state);
      for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1)
        step(state, new Map());
    }
  }
  assert.equal(state.phase, "matchOver");
  assert.equal(state.matchWinnerId, "p0");
  const matchStats = toView(state).matchStats;
  assert.equal(matchStats.length, 2);
  assert.deepEqual(
    matchStats.map((entry) => [
      entry.playerId,
      entry.roundWins,
      entry.roundsPlayed,
      entry.matchPlacement,
    ]),
    [
      ["p0", 5, 5, 1],
      ["p1", 0, 5, 2],
    ],
  );
  assert.deepEqual(state.leaderboard.get("p0"), {
    id: "p0",
    name: "Player 1",
    totalScoreUnits: 10 * POINT_UNIT,
    roundsPlayed: 5,
    roundWins: 5,
    matchWins: 1,
  });
  assert.deepEqual(state.leaderboard.get("p1"), {
    id: "p1",
    name: "Player 2",
    totalScoreUnits: 0,
    roundsPlayed: 5,
    roundWins: 0,
    matchWins: 0,
  });
  resetMatch(state, "rematch");
  assert.equal(state.matchId, "rematch");
  assert.equal(state.round, 1);
  assert.ok(
    [...state.players.values()].every((player) => player.roundWins === 0),
  );
  assert.equal(
    state.leaderboard.get("p0")!.matchWins,
    1,
    "session totals survive resetMatch",
  );
  assert.ok(
    [...state.matchStats.values()].every((entry) => entry.roundsPlayed === 0),
    "new match starts fresh stats",
  );
  assert.deepEqual(
    toView(state).matchStats,
    [],
    "stats table is exposed only at match over",
  );
  for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1) step(state, new Map());
  eliminatePlayer(state, "p1");
  step(state, new Map());
  assert.equal(state.leaderboard.get("p0")!.roundsPlayed, 6);
  assert.equal(state.leaderboard.get("p0")!.totalScoreUnits, 12 * POINT_UNIT);
});

test("overtime inset updates before collision and a 90-second unresolved round draws", () => {
  const shrinking = gameWithPlayers();
  enterPlaying(shrinking);
  shrinking.roundStartedTick = shrinking.tick - OVERTIME_START_TICK;
  step(shrinking, new Map());
  assert.equal(
    shrinking.boundaryInset,
    INITIAL_BOUNDARY_INSET + OVERTIME_INSET_PER_TICK,
  );

  const timeout = gameWithPlayers();
  enterPlaying(timeout);
  timeout.players.get("p0")!.x = 600;
  timeout.players.get("p0")!.y = 450;
  timeout.players.get("p1")!.x = 1000;
  timeout.players.get("p1")!.y = 450;
  timeout.roundStartedTick = timeout.tick - ROUND_DRAW_TICK + 1;
  const result = step(timeout, new Map());
  assert.equal(timeout.phase, "roundOver");
  assert.equal(timeout.roundWinnerId, undefined);
  assert.ok(
    result.events.some(
      (event) => event.type === "roundEnded" && event.winnerId === undefined,
    ),
  );
  assert.ok(
    timeout.roundPlacements.every(
      (placement) => placement.place === 1 && placement.scoreUnits === 0,
    ),
  );
  assert.ok(
    [...timeout.leaderboard.values()].every(
      (entry) => entry.totalScoreUnits === 0 && entry.roundsPlayed === 1,
    ),
  );
});

test("lifecycle commands enforce phase, capacity, identity, and connected-player guards", () => {
  assert.throws(() => createGame("", classicSettings()), /matchId/);
  const state = createGame("guards", classicSettings());
  assert.throws(() => startMatch(state), /requires 2-8/);
  addPlayer(state, { id: "a", name: "A", slot: 0, color: RIDER_COLORS[0] });
  assert.throws(
    () =>
      addPlayer(state, {
        id: "a",
        name: "again",
        slot: 1,
        color: RIDER_COLORS[1],
      }),
    /duplicate/,
  );
  assert.throws(
    () =>
      addPlayer(state, {
        id: "bad",
        name: "bad",
        slot: MAX_PLAYERS,
        color: "red",
      }),
    /invalid slot/,
  );
  assert.throws(
    () =>
      addPlayer(state, { id: "same-slot", name: "bad", slot: 0, color: "red" }),
    /occupied/,
  );
  addPlayer(state, { id: "b", name: "B", slot: 1, color: RIDER_COLORS[1] });
  setPlayerConnected(state, "b", false);
  assert.equal(
    toView(state).players.find((player) => player.id === "b")!.connected,
    false,
  );
  assert.throws(() => startMatch(state), /requires 2-8/);
  setPlayerConnected(state, "b", true);
  assert.throws(
    () => setPlayerConnected(state, "missing", true),
    /unknown player/,
  );
  startMatch(state);
  assert.throws(() => removePlayer(state, "a"), /invalid during countdown/);
  assert.throws(() => startMatch(state), /invalid during countdown/);
});

test("a finished match can replace every seat and start a clean rematch without restarting the server", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  state.round = 5;
  eliminatePlayer(state, "p1");
  step(state, new Map());
  assert.equal(state.phase, "matchOver");

  removePlayer(state, "p0");
  removePlayer(state, "p1");
  addPlayer(state, {
    id: "new-a",
    name: "New A",
    slot: 0,
    color: RIDER_COLORS[0],
  });
  addPlayer(state, {
    id: "new-b",
    name: "New B",
    slot: 1,
    color: RIDER_COLORS[1],
  });
  resetMatch(state, "replacement-match");

  assert.equal(state.phase, "countdown");
  assert.equal(state.matchId, "replacement-match");
  assert.deepEqual([...state.players.keys()].sort(), ["new-a", "new-b"]);
  assert.ok(
    [...state.players.values()].every(
      (player) => player.roundWins === 0 && player.alive,
    ),
  );
});

test("the larger arena and seeded pickup schedule replay deterministically", () => {
  const first = gameWithPlayers(2, "seeded-a", 123456);
  const second = gameWithPlayers(2, "seeded-b", 123456);
  assert.equal(first.width, 1600);
  assert.equal(first.height, 900);
  startMatch(first);
  startMatch(second);
  for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1) {
    step(first, new Map());
    step(second, new Map());
  }
  assert.equal(
    first.nextPickupSpawnTick,
    first.tick + pickupPacing(2).interval,
  );
  first.nextPickupSpawnTick = first.tick + 1;
  second.nextPickupSpawnTick = second.tick + 1;
  step(first, new Map());
  step(second, new Map());
  assert.equal(first.pickups.length, 1);
  assert.deepEqual(first.pickups, second.pickups);
  assert.equal(first.randomState, second.randomState);
});

test("countdown leave is stamped, scored once, and a later join receives no prior-round award", () => {
  const state = gameWithPlayers();
  startMatch(state);
  eliminatePlayer(state, "p1");
  assert.equal(state.roundParticipants.get("p1")!.eliminatedAtTick, 0);
  assert.equal(state.matchStats.get("p1")!.earlyExits, 1);
  for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1) step(state, new Map());
  assert.equal(state.phase, "roundOver");
  assert.deepEqual(
    state.roundPlacements.map((placement) => [
      placement.playerId,
      placement.place,
      placement.scoreUnits,
    ]),
    [
      ["p0", 1, 2 * POINT_UNIT],
      ["p1", 2, 0],
    ],
  );
  const totalAfterRound = state.leaderboard.get("p0")!.totalScoreUnits;
  step(state, new Map());
  assert.equal(
    state.leaderboard.get("p0")!.totalScoreUnits,
    totalAfterRound,
    "round-over ticks cannot score twice",
  );

  addPlayer(state, {
    id: "late",
    name: "Late",
    slot: 2,
    color: RIDER_COLORS[2],
  });
  assert.equal(state.leaderboard.get("late")!.roundsPlayed, 0);
  assert.ok(
    !state.roundPlacements.some((placement) => placement.playerId === "late"),
  );
  removePlayer(state, "p1");
  assert.ok(
    state.leaderboard.has("p1"),
    "seat departure preserves session history",
  );
  assert.ok(toView(state).leaderboard.some((entry) => entry.id === "p1"));
});

test("match-over recap is frozen and deeply detached from engine state", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  state.round = 5;
  eliminatePlayer(state, "p1");
  step(state, new Map());
  const before = toView(state).matchStats;
  eliminatePlayer(state, "p0");
  setPlayerConnected(state, "p0", false);
  const after = toView(state).matchStats;
  assert.deepEqual(after, before);
  assert.equal(state.players.get("p0")!.alive, true);
  after[0]!.deathsByCause.wall = 99;
  assert.notEqual(toView(state).matchStats[0]!.deathsByCause.wall, 99);
});

test("a fixed-rounds match ends on the standings leader even when another rider wins the final round", () => {
  // Regression for #19: the standings leader is not the final round's winner, which used to
  // throw inside applyRoundScores after partially mutating the state.
  const state = gameWithPlayers();
  state.settings = { ...defaultRoomSettings(), match: "rounds", length: 3 };
  enterPlaying(state);
  for (const loser of ["p1", "p1", "p0"] as const) {
    eliminatePlayer(state, loser);
    const result = step(state, new Map());
    assert.equal(
      result.events.filter((event) => event.type === "roundEnded").length,
      1,
    );
    if (state.phase !== "roundOver") break;
    state.tick = state.phaseEndsAtTick!;
    startNextRound(state);
    for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1)
      step(state, new Map());
  }

  assert.equal(state.phase, "matchOver");
  assert.equal(state.matchWinnerId, "p0");
  assert.equal(
    state.roundWinnerId,
    "p1",
    "the final round still belongs to its survivor",
  );
  assert.deepEqual(state.leaderboard.get("p0"), {
    id: "p0",
    name: "Player 1",
    totalScoreUnits: 4 * POINT_UNIT,
    roundsPlayed: 3,
    roundWins: 2,
    matchWins: 1,
  });
  assert.deepEqual(state.leaderboard.get("p1"), {
    id: "p1",
    name: "Player 2",
    totalScoreUnits: 2 * POINT_UNIT,
    roundsPlayed: 3,
    roundWins: 1,
    matchWins: 0,
  });
  // The state must stay usable: a crashed resolveRound used to re-throw on every later step.
  assert.doesNotThrow(() => {
    for (let tick = 0; tick < 5; tick += 1) step(state, new Map());
  });
  assert.equal(state.phase, "matchOver");
  assert.equal(toView(state).matchWinnerId, "p0");
});

test("a drawn final round still awards the fixed-rounds match to the standings leader", () => {
  const state = gameWithPlayers();
  state.settings = { ...defaultRoomSettings(), match: "rounds", length: 2 };
  enterPlaying(state);
  eliminatePlayer(state, "p1");
  step(state, new Map());
  assert.equal(state.phase, "roundOver");
  state.tick = state.phaseEndsAtTick!;
  startNextRound(state);
  for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1) step(state, new Map());
  state.obstacles = []; // the second round lays its own board; this one is decided by the draw clock alone
  Object.assign(state.players.get("p0")!, {
    x: 600,
    y: 450,
    angle: 0,
    trail: [],
  });
  Object.assign(state.players.get("p1")!, {
    x: 1000,
    y: 450,
    angle: 0,
    trail: [],
  });
  state.roundStartedTick = state.tick - ROUND_DRAW_TICK + 1;
  const result = step(state, new Map());

  assert.equal(state.phase, "matchOver");
  assert.equal(state.matchWinnerId, "p0");
  assert.equal(state.roundWinnerId, undefined);
  assert.ok(
    result.events.some(
      (event) => event.type === "roundEnded" && event.winnerId === undefined,
    ),
  );
  assert.ok(
    result.events.some(
      (event) => event.type === "matchEnded" && event.winnerId === "p0",
    ),
  );
  assert.deepEqual(state.leaderboard.get("p0"), {
    id: "p0",
    name: "Player 1",
    totalScoreUnits: 2 * POINT_UNIT,
    roundsPlayed: 2,
    roundWins: 1,
    matchWins: 1,
  });
  assert.deepEqual(state.leaderboard.get("p1"), {
    id: "p1",
    name: "Player 2",
    totalScoreUnits: 0 * POINT_UNIT,
    roundsPlayed: 2,
    roundWins: 0,
    matchWins: 0,
  });
});

test("a fixed-rounds leader who also wins the final round is credited exactly once", () => {
  const state = gameWithPlayers();
  state.settings = { ...defaultRoomSettings(), match: "rounds", length: 2 };
  enterPlaying(state);
  for (let round = 1; round <= 2; round += 1) {
    eliminatePlayer(state, "p1");
    step(state, new Map());
    if (state.phase !== "roundOver") break;
    state.tick = state.phaseEndsAtTick!;
    startNextRound(state);
    for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1)
      step(state, new Map());
  }

  assert.equal(state.phase, "matchOver");
  assert.equal(state.matchWinnerId, "p0");
  assert.deepEqual(state.leaderboard.get("p0"), {
    id: "p0",
    name: "Player 1",
    totalScoreUnits: 4 * POINT_UNIT,
    roundsPlayed: 2,
    roundWins: 2,
    matchWins: 1,
  });
  assert.equal(state.leaderboard.get("p1")!.matchWins, 0);
});

test("a tied match shares victory and credits both champions once", () => {
  const state = gameWithPlayers();
  state.settings = { ...defaultRoomSettings(), match: "rounds", length: 2 };
  enterPlaying(state);
  eliminatePlayer(state, "p1");
  step(state, new Map());
  state.tick = state.phaseEndsAtTick!;
  startNextRound(state);
  for (let tick = 0; tick < COUNTDOWN_TICKS; tick += 1) step(state, new Map());
  eliminatePlayer(state, "p0");
  const result = step(state, new Map());

  assert.equal(state.phase, "matchOver");
  assert.equal(state.matchWinnerId, undefined);
  assert.ok(
    result.events.some(
      (event) => event.type === "matchEnded" && event.winnerId === undefined,
    ),
  );
  assert.ok(
    [...state.leaderboard.values()].every(
      (entry) => entry.matchWins === 1 && entry.roundWins === 1,
    ),
  );
});

// The preview reads this flag off the snapshot, so if it stops tracking the room's setting every rider aims with a
// clamped ramp while the simulation still bounces, and the marker lies about where the bomb lands. The ramp maths and
// the settings parser are both well covered; this is the wire hop between them, which nothing else exercises (#182).
test("the snapshot carries the room aim-bounce flag, in both directions", () => {
  const state = createGame("aim-bounce-wire", classicSettings());
  assert.equal(
    toView(state).aimBounce,
    false,
    "the classic fixture parks its aim, and the snapshot says so",
  );
  state.settings = { ...defaultRoomSettings(), aimBounce: true };
  assert.equal(
    toView(state).aimBounce,
    true,
    "a room with bouncing on must reach the preview",
  );
  state.settings = { ...defaultRoomSettings(), aimBounce: false };
  assert.equal(
    toView(state).aimBounce,
    false,
    "a host who turned bouncing off must reach the preview",
  );
});

test("a tick runs three steps only while a round is live, a human rode in it and only bots survive", () => {
  const state = createGame("bots-only", classicSettings()),
    bots = new Set(["bot:1", "bot:2"]);
  addPlayer(state, {
    id: "human",
    name: "Human",
    slot: 0,
    color: "#fff",
    connected: true,
  });
  addPlayer(state, {
    id: "bot:1",
    name: "AI 1",
    slot: 1,
    color: "#f00",
    connected: true,
  });
  addPlayer(state, {
    id: "bot:2",
    name: "AI 2",
    slot: 2,
    color: "#0f0",
    connected: true,
  });
  assert.equal(stepsPerTick(state, bots), 1, "lobby");
  startMatch(state);
  assert.equal(stepsPerTick(state, bots), 1, "countdown");
  for (let i = 0; i < COUNTDOWN_TICKS; i++) step(state, new Map());
  assert.equal(state.phase, "playing");
  assert.equal(stepsPerTick(state, bots), 1, "the human still rides");
  eliminatePlayer(state, "human");
  assert.equal(state.phase, "playing");
  assert.equal(stepsPerTick(state, bots), BOTS_ONLY_STEPS_PER_TICK);
  assert.equal(BOTS_ONLY_STEPS_PER_TICK, 3);
  assert.equal(
    stepsPerTick(state, new Set(["human", "bot:1", "bot:2"])),
    1,
    "an all-bot showcase keeps its pace",
  );
  eliminatePlayer(state, "bot:1");
  step(state, new Map());
  assert.notEqual(state.phase, "playing");
  assert.equal(stepsPerTick(state, bots), 1, "the round is over");
});

test("a bots-only endgame climbs from three steps per tick to six: three seconds at 3×, then a step more every two seconds", () => {
  // Each stage spans seconds × TICK_HZ × count game ticks, since the game's clock runs `count` ticks per log tick.
  const stages: [elapsed: number, count: number][] = [
    [0, 3],
    [179, 3],
    [180, 4],
    [339, 4],
    [340, 5],
    [539, 5],
    [540, 6],
    [10_000, 6],
  ];
  for (const [elapsed, count] of stages)
    assert.equal(botsOnlySteps(elapsed), count, `${elapsed} game ticks in`);
  assert.equal(BOTS_ONLY_MAX_STEPS_PER_TICK, 6);

  const state = createGame("bots-only-ramp", classicSettings()),
    bots = new Set(["bot:1", "bot:2"]);
  for (const [id, slot] of [
    ["human", 0],
    ["late", 1],
    ["bot:1", 2],
    ["bot:2", 3],
  ] as const)
    addPlayer(state, { id, name: id, slot, color: "#fff", connected: true });
  startMatch(state);
  for (let i = 0; i < COUNTDOWN_TICKS; i++) step(state, new Map());
  assert.equal(state.phase, "playing");
  eliminatePlayer(state, "human");
  state.tick += 200;
  assert.equal(
    stepsPerTick(state, bots),
    1,
    "one human still rides, whatever the clock says",
  );
  eliminatePlayer(state, "late");
  const out = state.tick;
  for (const [elapsed, count] of stages) {
    state.tick = out + elapsed;
    assert.equal(
      stepsPerTick(state, bots),
      count,
      `${elapsed} game ticks after the last human went out`,
    );
  }
  assert.equal(
    stepsPerTick(state, new Set(["human", "late", "bot:1", "bot:2"])),
    1,
    "an all-bot showcase never speeds up",
  );
});
