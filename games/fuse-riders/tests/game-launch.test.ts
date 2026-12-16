import assert from "node:assert/strict";
import test from "node:test";
import { defaultRoomSettings } from "../src/engine/room-settings.ts";
import {
  BOMB_FLIGHT_TICKS,
  BOMB_MAX_CHARGE_TICKS,
  BOMB_MAX_LAUNCH_DISTANCE,
  BOMB_MIN_LAUNCH_DISTANCE,
} from "../src/engine/bomb-launch.ts";
import {
  BOMB_COOLDOWN_TICKS,
  BOMB_FUSE_TICKS,
  BOMB_BLAST_RANGE,
} from "../src/engine/tuning.ts";
import { eliminatePlayer, startNextRound, step } from "../src/engine/game.ts";
import { toView } from "../src/engine/view.ts";
import { setArmed } from "./fixtures/rider-state.ts";
import { isArmed } from "../src/engine/weapons.ts";
import {
  fixedFlightPath,
  gameWithPlayers,
  enterPlaying,
  inputs,
} from "./fixtures/match-state.ts";

test("bomb input charges, launches on release, caps one live bomb, chains once, and observes cooldown", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  const other = state.players.get("p1")!;
  owner.x = 500;
  owner.y = 350;
  owner.angle = 0;
  other.x = 900;
  other.y = 600;
  let result = step(
    state,
    inputs(["p0", { bomb: true, bombCommands: [{ action: "press" }] }]),
  );
  assert.equal(state.bombs.size, 0);
  assert.equal(owner.bombChargeStartedTick, state.tick);
  result = step(state, inputs(["p0", { bomb: true }]));
  assert.equal(
    state.bombs.size,
    0,
    "held input without an edge only continues charging",
  );
  result = step(
    state,
    inputs(["p0", { bomb: false, bombCommands: [{ action: "release" }] }]),
  );
  assert.equal(state.bombs.size, 1);
  const firstBomb = [...state.bombs.values()][0]!;
  assert.equal(
    firstBomb.blastRange,
    90,
    "base radius is 60% of the original 150",
  );
  assert.equal(firstBomb.explodeAtTick, state.tick + BOMB_FUSE_TICKS);
  assert.equal(firstBomb.landsAtTick, state.tick + BOMB_FLIGHT_TICKS);
  assert.equal(firstBomb.launchX, owner.x);
  assert.equal(
    firstBomb.x - firstBomb.launchX,
    BOMB_MIN_LAUNCH_DISTANCE +
      (2 * (BOMB_MAX_LAUNCH_DISTANCE - BOMB_MIN_LAUNCH_DISTANCE)) /
        BOMB_MAX_CHARGE_TICKS,
  );
  assert.equal(owner.bombReadyAtTick, state.tick + BOMB_COOLDOWN_TICKS);
  assert.equal(
    result.events.filter((event) => event.type === "bombPlaced").length,
    1,
  );

  result = step(
    state,
    inputs(["p0", { bomb: true, bombCommands: [{ action: "press" }] }]),
  );
  assert.equal(state.bombs.size, 1);
  assert.equal(
    result.events.filter((event) => event.type === "bombPlaced").length,
    0,
  );

  state.bombs.set(77, {
    id: 77,
    ownerId: "p1",
    launchX: firstBomb.x + BOMB_BLAST_RANGE / 2,
    launchY: firstBomb.y,
    x: firstBomb.x + BOMB_BLAST_RANGE / 2,
    y: firstBomb.y,
    launchedTick: state.tick,
    landsAtTick: state.tick,
    flightPath: fixedFlightPath({
      x: firstBomb.x + BOMB_BLAST_RANGE / 2,
      y: firstBomb.y,
    }),
    explodeAtTick: state.tick + 999,
    blastRange: 150,
  });
  firstBomb.explodeAtTick = state.tick + 1;
  firstBomb.landsAtTick = state.tick;
  result = step(state, inputs(["p0", { bomb: false }]));
  assert.deepEqual(
    result.events
      .filter((event) => event.type === "explosion")
      .map((event) => event.bombId),
    [firstBomb.id, 77],
  );
  assert.equal(state.bombs.size, 0);
  assert.equal(state.matchStats.get("p0")!.bombsPlaced, 1);
  assert.equal(state.matchStats.get("p0")!.bombsExploded, 1);
  assert.equal(state.matchStats.get("p1")!.bombsExploded, 1);

  result = step(
    state,
    inputs([
      "p0",
      {
        bomb: true,
        bombCommands: [{ action: "press" }, { action: "release" }],
      },
    ]),
  );
  assert.equal(
    result.events.filter((event) => event.type === "bombPlaced").length,
    0,
    "cooldown rejects a fresh edge",
  );
});

test("quick bomb action bursts launch at minimum range and cancel paths never launch", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  owner.x = 500;
  owner.y = 450;
  owner.angle = 0;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 700;
  step(
    state,
    inputs(["p0", { bomb: false, bombCommands: [{ action: "release" }] }]),
  );
  assert.equal(
    state.bombs.size,
    0,
    "release without accepted charge is ignored",
  );
  const launched = step(
    state,
    inputs([
      "p0",
      {
        bomb: false,
        bombCommands: [{ action: "press" }, { action: "release" }],
      },
    ]),
  );
  const bomb = [...state.bombs.values()][0]!;
  assert.equal(bomb.x - bomb.launchX, BOMB_MIN_LAUNCH_DISTANCE);
  assert.equal(
    launched.events.filter((event) => event.type === "bombPlaced").length,
    1,
  );
  assert.equal(toView(state).bombs[0]!.launchedTick, state.tick);

  state.bombs.clear();
  owner.bombReadyAtTick = state.tick;
  step(
    state,
    inputs(["p0", { bomb: true, bombCommands: [{ action: "press" }] }]),
  );
  assert.equal(
    toView(state).players.find((player) => player.id === owner.id)!
      .bombChargeStartedTick,
    state.tick,
  );
  step(
    state,
    inputs([
      "p0",
      {
        bomb: false,
        bombCommands: [{ action: "cancel" }, { action: "release" }],
      },
    ]),
  );
  assert.equal(state.bombs.size, 0);
  assert.equal(owner.bombChargeStartedTick, undefined);

  step(
    state,
    inputs(["p0", { bomb: true, bombCommands: [{ action: "press" }] }]),
  );
  eliminatePlayer(state, owner.id);
  assert.equal(owner.bombChargeStartedTick, undefined);
});

type AimCase = readonly [
  chargeTicks: number | undefined,
  distance: number,
  aimBounce?: boolean,
  holdTicks?: number,
];
function checkRelease([
  bombChargeTicks,
  distance,
  aimBounce = false,
  holdTicks = 8,
]: AimCase) {
  const state = gameWithPlayers();
  if (bombChargeTicks !== undefined)
    state.settings = {
      ...defaultRoomSettings(),
      bombChargeTicks,
      aimBounce,
    };
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  owner.x = 500;
  owner.y = 300;
  owner.angle = 0;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 700;
  step(
    state,
    inputs(["p0", { bomb: true, bombCommands: [{ action: "press" }] }]),
  );
  const startedTick = state.tick;
  for (let tick = 1; tick < holdTicks; tick++) {
    step(state, inputs(["p0", { right: true, bomb: true }]));
    assert.equal(
      state.bombs.size,
      0,
      "steering while charging must not launch",
    );
  }
  step(
    state,
    inputs(["p0", { right: true, bombCommands: [{ action: "release" }] }]),
  );
  const bomb = [...state.bombs.values()][0]!;
  assert.equal(state.tick - startedTick, holdTicks);
  assert.ok(owner.angle > 0, "rider keeps steering throughout the charge");
  assert.ok(
    Math.abs(
      Math.hypot(bomb.x - bomb.launchX, bomb.y - bomb.launchY) - distance,
    ) < 1e-8,
  );
  assert.ok(
    Math.abs(bomb.x - (owner.x + Math.cos(owner.angle) * distance)) < 1e-8,
  );
  assert.ok(
    Math.abs(bomb.y - (owner.y + Math.sin(owner.angle) * distance)) < 1e-8,
  );
  assert.equal(toView(state).bombChargeTicks, bombChargeTicks ?? 8);
  assert.equal(owner.bombChargeStartedTick, undefined);
}
test("bomb uses the configured aim time while steering and follows the release heading", () => {
  for (const aim of [
    [undefined, 400],
    [24, 200],
    [2, 400],
    [8, 156.25, true, 2],
    [8, 156.25, true, 16],
    [8, 400, true, 9],
  ] as const) {
    checkRelease(aim);
  }
});

test("charged launches cap and clamp to the active safe interior", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  owner.x = state.width - state.boundaryInset - 50;
  owner.y = 450;
  owner.angle = 0;
  state.players.get("p1")!.x = 800;
  state.players.get("p1")!.y = 700;
  owner.bombChargeStartedTick = state.tick - BOMB_MAX_CHARGE_TICKS - 100;
  step(
    state,
    inputs(["p0", { bomb: false, bombCommands: [{ action: "release" }] }]),
  );
  const bomb = [...state.bombs.values()][0]!;
  assert.equal(bomb.x, state.width - state.boundaryInset - 7);
  assert.ok(
    bomb.x - bomb.launchX < BOMB_MAX_LAUNCH_DISTANCE,
    "boundary clamp shortens the flight endpoint",
  );
  assert.equal(bomb.landsAtTick - bomb.launchedTick, BOMB_FLIGHT_TICKS);
});

test("a flying bomb cannot explode or chain-trigger before landing", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  state.players.get("p0")!.x = 1000;
  state.players.get("p0")!.y = 700;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 700;
  state.bombs.set(1, {
    id: 1,
    ownerId: "p0",
    launchX: 500,
    launchY: 450,
    x: 600,
    y: 450,
    launchedTick: state.tick,
    landsAtTick: state.tick + 5,
    explodeAtTick: state.tick + 1,
    blastRange: 150,
    flightPath: fixedFlightPath({ x: 600, y: 450 }),
  });
  state.bombs.set(2, {
    id: 2,
    ownerId: "p1",
    launchX: 500,
    launchY: 450,
    x: 500,
    y: 450,
    launchedTick: 0,
    landsAtTick: 0,
    explodeAtTick: state.tick + 1,
    blastRange: 150,
    flightPath: fixedFlightPath({ x: 500, y: 450 }),
  });
  const result = step(state, new Map());
  assert.deepEqual(
    result.events
      .filter((event) => event.type === "explosion")
      .map((event) => event.bombId),
    [2],
  );
  assert.equal(state.bombs.has(1), true);
});

test("Triple Shot releases one deterministic straight three-bomb volley", () => {
  const state = gameWithPlayers(3, "modifier-launch", 99);
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  owner.x = 500;
  owner.y = 450;
  owner.angle = 0;
  setArmed(owner, "triple", true);
  state.players.get("p1")!.x = 850;
  state.players.get("p1")!.y = 600;
  state.players.get("p2")!.x = 1300;
  state.players.get("p2")!.y = 700;
  const result = step(
    state,
    inputs([
      "p0",
      {
        bomb: false,
        bombCommands: [{ action: "press" }, { action: "release" }],
      },
    ]),
  );
  const bombs = [...state.bombs.values()];
  assert.equal(bombs.length, 3);
  assert.equal(
    result.events.filter((event) => event.type === "bombPlaced").length,
    3,
  );
  assert.ok(bombs.every((bomb) => bomb.flightPath.length === 7));
  assert.notEqual(bombs[0]!.flightPath[1]!.y, bombs[2]!.flightPath[1]!.y);
  assert.equal(isArmed(owner, "triple"), false);
  assert.equal(state.matchStats.get("p0")!.bombsPlaced, 3);
  assert.equal(owner.bombReadyAtTick, state.tick + BOMB_COOLDOWN_TICKS);
  const snapshot = toView(state).bombs;
  snapshot[0]!.flightPath[0]!.x = -1;
  assert.notEqual(toView(state).bombs[0]!.flightPath[0]!.x, -1);
});

test("invalid release and cancellation preserve launch modifiers", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  setArmed(owner, "triple", true);
  step(
    state,
    inputs(["p0", { bomb: false, bombCommands: [{ action: "release" }] }]),
  );
  step(
    state,
    inputs(["p0", { bomb: true, bombCommands: [{ action: "press" }] }]),
  );
  step(
    state,
    inputs(["p0", { bomb: false, bombCommands: [{ action: "cancel" }] }]),
  );
  assert.equal(state.bombs.size, 0);
  assert.equal(isArmed(owner, "triple"), true);
});

test("Five Shot survives Triple collection and cancellation, then launches five with one cooldown", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const player = state.players.get("p0")!;
  player.x = 500;
  player.y = 450;
  player.angle = 0;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 700;
  for (const type of ["five", "triple"] as const) {
    state.pickups = [
      {
        id: 1,
        type,
        x: player.x + 2,
        y: player.y,
      },
    ];
    step(state, new Map());
  }
  assert.equal(toView(state).players[0]!.fiveShotArmed, true);
  assert.equal(state.matchStats.get("p0")!.fivePickups, 1);
  step(
    state,
    inputs([
      "p0",
      {
        bomb: false,
        bombCommands: [
          { action: "press" },
          { action: "cancel" },
          { action: "release" },
        ],
      },
    ]),
  );
  assert.equal(isArmed(player, "five"), true);
  assert.equal(state.bombs.size, 0);
  step(
    state,
    inputs([
      "p0",
      {
        bomb: false,
        bombCommands: [{ action: "press" }, { action: "release" }],
      },
    ]),
  );
  const bombs = [...state.bombs.values()];
  assert.equal(bombs.length, 5);
  assert.deepEqual(
    bombs.map((b) => b.flightPath[0]!.angle),
    [-0.44, -0.22, 0, 0.22, 0.44],
  );
  assert.ok(
    bombs.every(
      (b) =>
        b.landsAtTick === bombs[0]!.landsAtTick &&
        b.explodeAtTick === bombs[0]!.explodeAtTick,
    ),
  );
  assert.equal(player.bombReadyAtTick, state.tick + BOMB_COOLDOWN_TICKS);
  assert.equal(isArmed(player, "five"), false);
  assert.equal(isArmed(player, "triple"), false);
  setArmed(player, "five", true);
  step(
    state,
    inputs([
      "p0",
      {
        bomb: false,
        bombCommands: [{ action: "press" }, { action: "release" }],
      },
    ]),
  );
  assert.equal(state.bombs.size, 5);
  assert.equal(isArmed(player, "five"), true);
  eliminatePlayer(state, "p1");
  step(state, new Map());
  state.tick = state.phaseEndsAtTick!;
  startNextRound(state);
  assert.equal(isArmed(player, "five"), false);
});
