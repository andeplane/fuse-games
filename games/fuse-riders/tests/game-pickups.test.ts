import {
  pickupPacing,
  powerBlastRadius,
  powerReloadTicks,
} from "../src/engine/power-progression.js";
import assert from "node:assert/strict";
import test from "node:test";
import {
  DRUNK_DURATION_TICKS,
  drunkHeadingOffset,
} from "../src/engine/drunk.ts";
import {
  BOMB_COOLDOWN_TICKS,
  BOMB_FUSE_TICKS,
  BOMB_BLAST_RANGE,
  STAR_DURATION_TICKS,
  riderMotionStep,
} from "../src/engine/tuning.ts";
import { eliminatePlayer, startNextRound, step } from "../src/engine/game.ts";
import { toView } from "../src/engine/view.ts";
import { setEffect } from "./fixtures/rider-state.ts";
import { effectSince, effectUntil } from "../src/engine/effects.ts";
import { isArmed } from "../src/engine/weapons.ts";
import {
  fixedFlightPath,
  gameWithPlayers,
  enterPlaying,
  inputs,
} from "./fixtures/match-state.ts";

test("first Power pickup applies both weapon upgrades on the collection tick", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const player = state.players.get("p0")!;
  Object.assign(player, { x: 500, y: 450, angle: 0, powerPickups: 0 });
  Object.assign(state.players.get("p1")!, { x: 1200, y: 700 });
  state.pickups = [{ id: 1, type: "power", x: 503, y: 450 }];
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
  assert.equal(player.powerPickups, 1);
  assert.equal(state.pickups.length, 0);
  const bomb = [...state.bombs.values()][0]!;
  assert.equal(bomb.blastRange, powerBlastRadius(player.powerPickups));
  assert.ok(bomb.blastRange > BOMB_BLAST_RANGE);
  assert.equal(
    player.bombReadyAtTick,
    state.tick + powerReloadTicks(player.powerPickups),
  );
  assert.ok(player.reloadDurationTicks < BOMB_COOLDOWN_TICKS);
  assert.equal(bomb.explodeAtTick - bomb.launchedTick, BOMB_FUSE_TICKS);
});

test("a star collected on the swept path rescues and reflects a wall hit, then expires sharply", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const player = state.players.get("p0")!;
  const other = state.players.get("p1")!;
  player.x = state.boundaryInset + 7.1;
  player.y = 450;
  player.angle = Math.PI;
  other.x = 1200;
  other.y = 700;
  state.pickups = [
    {
      id: 1,
      type: "star",
      x: player.x,
      y: player.y,
    },
  ];
  step(state, new Map());
  assert.equal(player.alive, true);
  assert.equal(state.roundParticipants.get("p0")!.eliminatedAtTick, undefined);
  assert.equal(player.x, state.boundaryInset + 7);
  assert.ok(Math.abs(player.angle) < 1e-8);
  assert.equal(effectUntil(player, "star"), state.tick + STAR_DURATION_TICKS);
  assert.equal(state.matchStats.get("p0")!.starPickups, 1);
  assert.equal(state.matchStats.get("p0")!.pickupsCollected, 1);
  assert.equal(state.matchStats.get("p0")!.invulnerableTicks, 1);
  assert.equal(state.matchStats.get("p0")!.wallBounces, 1);

  setEffect(player, "star", state.tick + 1);
  other.trail = [
    {
      x1: player.x + 3,
      y1: 400,
      x2: player.x + 3,
      y2: 500,
      createdTick: 0,
      expiresAtTick: state.tick + 100,
    },
  ];
  step(state, new Map());
  assert.equal(
    player.alive,
    false,
    "the first unprotected sweep checks a trail containing the rider",
  );
});

test("star head contact kills only a normal rider while two stars pass through", () => {
  const asymmetric = gameWithPlayers();
  enterPlaying(asymmetric);
  const star = asymmetric.players.get("p0")!;
  const normal = asymmetric.players.get("p1")!;
  star.x = 500;
  star.y = 450;
  star.angle = 0;
  setEffect(star, "star", asymmetric.tick + 2);
  normal.x = 520;
  normal.y = 450;
  normal.angle = Math.PI;
  step(asymmetric, new Map());
  assert.equal(star.alive, true);
  assert.equal(normal.alive, false);

  const both = gameWithPlayers();
  enterPlaying(both);
  const first = both.players.get("p0")!;
  const second = both.players.get("p1")!;
  first.x = 500;
  first.y = 450;
  first.angle = 0;
  setEffect(first, "star", both.tick + 2);
  second.x = 520;
  second.y = 450;
  second.angle = Math.PI;
  setEffect(second, "star", both.tick + 2);
  step(both, new Map());
  assert.equal(first.alive, true);
  assert.equal(second.alive, true);
});

test("persistent pickups respect the active cap and impossible safe interior stays bounded", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  state.pickups = Array.from({ length: pickupPacing(2).cap }, (_, index) => ({
    id: index + 1,
    type: "power" as const,
    x: 700 + index * 40,
    y: 450,
  }));
  state.nextPickupSpawnTick = state.tick + 1;
  step(state, new Map());
  assert.equal(
    state.pickups.length,
    pickupPacing(2).cap,
    "a full board prevents further spawns",
  );
  assert.deepEqual(
    state.pickups.map((pickup) => pickup.id),
    Array.from({ length: pickupPacing(2).cap }, (_, i) => i + 1),
  );

  state.pickups = [];
  state.width = 100;
  state.height = 100;
  state.nextPickupSpawnTick = state.tick + 1;
  step(state, new Map());
  assert.equal(
    state.pickups.length,
    0,
    "an empty safe rectangle skips instead of looping",
  );
});

test("beer pickup debuffs every other living rider, refreshes, and keeps the collector unchanged", () => {
  const state = gameWithPlayers(3, "beer-match", 2468);
  enterPlaying(state);
  const collector = state.players.get("p0")!;
  const target = state.players.get("p1")!;
  const other = state.players.get("p2")!;
  collector.x = 500;
  collector.y = 450;
  collector.angle = 0;
  setEffect(collector, "drunk", state.tick + 12);
  target.x = 900;
  target.y = 300;
  target.angle = 0;
  setEffect(target, "drunk", state.tick + 5);
  other.x = 1100;
  other.y = 700;
  other.angle = 0;
  state.pickups = [{ id: 1, type: "beer", x: 503, y: 450 }];

  step(state, new Map());
  assert.equal(
    effectUntil(collector, "drunk"),
    state.tick + 11,
    "collection does not cure or replace the collector existing debuff",
  );
  assert.equal(effectUntil(target, "drunk"), state.tick + DRUNK_DURATION_TICKS);
  assert.equal(effectUntil(other, "drunk"), state.tick + DRUNK_DURATION_TICKS);
  assert.equal(state.matchStats.get("p0")!.beerPickups, 1);
  assert.equal(state.matchStats.get("p0")!.pickupsCollected, 1);

  const startedTick = effectSince(target, "drunk");
  const angleBefore = target.angle;
  const expectedNoise =
    drunkHeadingOffset(
      state.seed,
      target.id,
      state.tick + 1,
      effectSince(target, "drunk"),
      effectUntil(target, "drunk"),
    ) - target.drunkHeadingOffset;
  const { turn } = riderMotionStep(
    target,
    state.tick + 1,
    state.roundStartedTick,
  );
  step(state, inputs(["p1", { left: true }]));
  const expectedAngle =
    (((angleBefore - turn + expectedNoise) % (Math.PI * 2)) + Math.PI * 2) %
    (Math.PI * 2);
  assert.ok(
    Math.abs(target.angle - expectedAngle) < 1e-10,
    "normal steering and deterministic wobble are added",
  );

  state.pickups = [
    {
      id: 2,
      type: "beer",
      x: collector.x + 3,
      y: collector.y,
    },
  ];
  step(state, new Map());
  assert.equal(
    effectUntil(target, "drunk"),
    state.tick + DRUNK_DURATION_TICKS,
    "a second beer refreshes without stacking",
  );
  assert.equal(
    effectSince(target, "drunk"),
    startedTick,
    "refresh preserves the sway phase",
  );
});

test("drunk wobble expires at the strict tick boundary and resets between rounds", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const player = state.players.get("p0")!;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 700;
  player.x = 500;
  player.y = 450;
  player.angle = 0;
  setEffect(player, "drunk", state.tick + 1);
  step(state, new Map());
  assert.equal(
    player.angle,
    0,
    "drunkUntilTick equal to the current tick is expired",
  );
  setEffect(player, "drunk", state.tick + 50);
  eliminatePlayer(state, "p1");
  step(state, new Map());
  state.tick = state.phaseEndsAtTick!;
  startNextRound(state);
  assert.equal(effectUntil(player, "drunk"), 0);
  assert.equal(effectSince(player, "drunk"), 0);
  assert.equal(player.drunkHeadingOffset, 0);
  assert.equal(
    toView(state).players.find((candidate) => candidate.id === player.id)!
      .drunkUntilTick,
    0,
  );
});

test("modifier pickups arm one use, refresh without stacking, and reset between rounds", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const player = state.players.get("p0")!;
  player.x = 500;
  player.y = 450;
  player.angle = 0;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 700;
  state.pickups = (["triple", "orbitShield"] as const).map((type, index) => ({
    id: index + 1,
    type,
    x: 502 + index * 2,
    y: 450,
    expiresAtTick: state.tick + 100,
  }));
  step(state, new Map());
  assert.equal(isArmed(player, "triple"), true);
  assert.equal(player.shielded, true);
  assert.deepEqual(
    [
      state.matchStats.get("p0")!.triplePickups,
      state.matchStats.get("p0")!.shieldPickups,
    ],
    [1, 1],
  );
  state.pickups = [
    {
      id: 9,
      type: "triple",
      x: player.x + 2,
      y: player.y,
    },
  ];
  step(state, new Map());
  assert.equal(isArmed(player, "triple"), true);

  eliminatePlayer(state, "p1");
  step(state, new Map());
  state.tick = state.phaseEndsAtTick!;
  startNextRound(state);
  assert.equal(isArmed(player, "triple"), false);
  assert.equal(player.shielded, false);
  assert.equal(effectUntil(player, "shieldGrace"), 0);
});

test("orbit shields absorb a whole clustered hazard tick and grace protects until strict expiry", () => {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  const shield = state.players.get("p0")!;
  const collider = state.players.get("p1")!;
  const bomber = state.players.get("p2")!;
  shield.x = 500;
  shield.y = 450;
  shield.angle = 0;
  shield.shielded = true;
  collider.x = 520;
  collider.y = 450;
  collider.angle = Math.PI;
  bomber.x = 1200;
  bomber.y = 700;
  state.bombs.set(90, {
    id: 90,
    ownerId: "p2",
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
  step(state, new Map());
  assert.equal(shield.alive, true);
  assert.equal(shield.shielded, false);
  assert.equal(effectUntil(shield, "shieldGrace"), state.tick + 10);

  collider.trail = [
    {
      x1: shield.x + 3,
      y1: 400,
      x2: shield.x + 3,
      y2: 500,
      createdTick: 0,
      expiresAtTick: state.tick + 100,
    },
  ];
  step(state, new Map());
  assert.equal(
    shield.alive,
    true,
    "grace blocks the trail after the clustered break tick",
  );
  setEffect(shield, "shieldGrace", state.tick + 1);
  step(state, new Map());
  assert.equal(
    shield.alive,
    false,
    "grace is expired when untilTick equals the current tick",
  );
});

test("two shields both break on contact while Star preserves its stored shield", () => {
  const both = gameWithPlayers();
  enterPlaying(both);
  const first = both.players.get("p0")!;
  const second = both.players.get("p1")!;
  first.x = 500;
  first.y = 450;
  first.angle = 0;
  first.shielded = true;
  second.x = 520;
  second.y = 450;
  second.angle = Math.PI;
  second.shielded = true;
  step(both, new Map());
  assert.equal(first.alive, true);
  assert.equal(second.alive, true);
  assert.equal(first.shielded, false);
  assert.equal(second.shielded, false);

  const star = gameWithPlayers();
  enterPlaying(star);
  const protectedPlayer = star.players.get("p0")!;
  const normal = star.players.get("p1")!;
  protectedPlayer.x = 500;
  protectedPlayer.y = 450;
  protectedPlayer.angle = 0;
  protectedPlayer.shielded = true;
  setEffect(protectedPlayer, "star", star.tick + 2);
  normal.x = 520;
  normal.y = 450;
  normal.angle = Math.PI;
  step(star, new Map());
  assert.equal(protectedPlayer.alive, true);
  assert.equal(protectedPlayer.shielded, true);
  assert.equal(normal.alive, false);
});

test("shield break reflects an outward wall sweep and records the bounce", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const player = state.players.get("p0")!;
  player.x = state.boundaryInset + 7.1;
  player.y = 450;
  player.angle = Math.PI;
  player.shielded = true;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 700;
  step(state, new Map());
  assert.equal(player.alive, true);
  assert.equal(player.x, state.boundaryInset + 7);
  assert.ok(Math.abs(player.angle) < 1e-8);
  assert.equal(state.matchStats.get("p0")!.wallBounces, 1);
});
