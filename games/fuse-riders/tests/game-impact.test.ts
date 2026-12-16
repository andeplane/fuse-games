import {
  powerBlastRadius,
  powerReloadTicks,
} from "../src/engine/power-progression.js";
import assert from "node:assert/strict";
import test from "node:test";
import {
  BOMB_COOLDOWN_TICKS,
  BOMB_FUSE_TICKS,
  BOMB_BLAST_RANGE,
} from "../src/engine/tuning.ts";
import { eliminatePlayer, startNextRound, step } from "../src/engine/game.ts";
import { toView } from "../src/engine/view.ts";
import { setArmed, setEffect } from "./fixtures/rider-state.ts";
import { isArmed } from "../src/engine/weapons.ts";
import {
  fixedFlightPath,
  gameWithPlayers,
  enterPlaying,
  inputs,
} from "./fixtures/match-state.ts";

test("radial blast hits diagonal riders, clears diagonal trails and chains diagonal bombs", () => {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  const rider = state.players.get("p0")!;
  rider.x = 590;
  rider.y = 590;
  rider.angle = 0;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 750;
  const distant = state.players.get("p2")!;
  distant.x = 1000;
  distant.y = 300;
  distant.trail = [
    { x1: 560, y1: 560, x2: 580, y2: 580, createdTick: 0, expiresAtTick: 999 },
  ];
  for (const [id, x, y] of [
    [1, 500, 500],
    [2, 400, 400],
    [3, 350, 650],
  ] as const)
    state.bombs.set(id, {
      id,
      ownerId: "p1",
      launchX: x,
      launchY: y,
      x,
      y,
      launchedTick: 0,
      landsAtTick: 0,
      explodeAtTick: id === 1 ? state.tick + 1 : state.tick + 100,
      blastRange: 150,
      flightPath: fixedFlightPath({ x: x, y: y }),
    });
  const result = step(state, new Map());
  assert.equal(rider.alive, false);
  assert.deepEqual(
    result.events.filter((e) => e.type === "explosion").map((e) => e.bombId),
    [1, 2],
  );
  assert.equal(
    state.bombs.has(3),
    true,
    "outside the disk despite being inside the square",
  );
  assert.ok(distant.trail.every((t) => t.x1 !== 560));
});

function launchAtRider(protection: "none" | "star" | "shield") {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  const victim = state.players.get("p1")!;
  victim.x = 1055;
  victim.y = 450;
  victim.angle = 0;
  setEffect(victim, "star", protection === "star" ? state.tick + 20 : 0);
  victim.shielded = protection === "shield";
  const owner = state.players.get("p0")!;
  owner.x = 500;
  owner.y = 450;
  state.players.get("p2")!.x = 1200;
  state.players.get("p2")!.y = 700;
  for (const player of state.players.values()) player.trail = [];
  state.bombs.set(99, {
    id: 99,
    ownerId: "p0",
    launchX: 500,
    launchY: 450,
    x: 1100,
    y: 450,
    launchedTick: state.tick,
    landsAtTick: state.tick + 6,
    explodeAtTick: state.tick + 40,
    blastRange: 90,
    flightPath: Array.from({ length: 7 }, (_, i) => ({
      x: 500 + i * 100,
      y: 450,
      angle: 0,
    })),
  });
  return { state, victim, owner };
}
function checkLandingHit(protection: "none" | "star" | "shield") {
  const { state, victim, owner } = launchAtRider(protection);
  for (let tick = 0; tick < 5; tick++) step(state, new Map());
  assert.equal(victim.alive, true, "flight is harmless");
  step(state, new Map());
  assert.equal(victim.alive, protection !== "none");
  assert.equal(owner.alive, true, "owner is not struck by their own launch");
  assert.equal(state.blasts.length, 0, "impact damage precedes the explosion");
  assert.equal(state.bombs.has(99), true, "bomb keeps its fuse after the hit");
  if (protection === "shield") assert.equal(victim.shielded, false);
}
test("bomb landing hits a rider before detonation, respecting star and shield", () => {
  for (const protection of ["none", "star", "shield"] as const) {
    checkLandingHit(protection);
  }
});

test("a bomb landing inside an active blast chains immediately", () => {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  state.blasts.push({
    bombId: 98,
    ownerId: "p0",
    circle: { x: 800, y: 450, radius: 90 },
    expiresAtTick: state.tick + 8,
  });
  state.bombs.set(99, {
    id: 99,
    ownerId: "p1",
    launchX: 800,
    launchY: 450,
    x: 800,
    y: 450,
    launchedTick: state.tick,
    landsAtTick: state.tick + 1,
    explodeAtTick: state.tick + 40,
    blastRange: 90,
    flightPath: fixedFlightPath({ x: 800, y: 450 }),
  });
  step(state, new Map());
  assert.equal(state.bombs.has(99), false);
  assert.equal(state.blasts.filter((blast) => blast.bombId === 99).length, 1);
});

function previewAt(stage: "landed" | "airborne") {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  const rider = state.players.get("p1")!;
  rider.x = 600;
  rider.y = 500;
  rider.angle = 0;
  state.players.get("p0")!.x = 200;
  state.players.get("p0")!.y = 200;
  state.players.get("p2")!.x = 1200;
  state.players.get("p2")!.y = 700;
  for (const player of state.players.values()) player.trail = [];
  state.bombs.set(99, {
    id: 99,
    ownerId: "p0",
    launchX: 500,
    launchY: 450,
    x: 600,
    y: 450,
    launchedTick: state.tick,
    landsAtTick: state.tick + (stage === "airborne" ? 6 : 0),
    explodeAtTick: state.tick + 40,
    blastRange: 140,
    flightPath: Array.from({ length: 7 }, (_, i) => ({
      x: 500 + (i * 100) / 6,
      y: 450,
      angle: 0,
    })),
  });
  return { state, rider };
}
test("blast preview is harmless before the fuse, both in flight and after landing", () => {
  for (const stage of ["landed", "airborne"] as const) {
    const { state, rider } = previewAt(stage);
    for (let tick = 0; tick < 8; tick++) step(state, new Map());
    assert.equal(
      rider.alive,
      true,
      "inside the large preview but outside the physical bomb",
    );
    assert.equal(state.blasts.length, 0);
    state.bombs.get(99)!.explodeAtTick = state.tick + 1;
    step(state, new Map());
    assert.equal(
      rider.alive,
      false,
      "radius becomes lethal only when bomb detonates",
    );
  }
});

test("bomb skips riders along flight and only snipes at its landing position", () => {
  const state = gameWithPlayers(4);
  enterPlaying(state);
  for (const player of state.players.values()) {
    player.trail = [];
    player.angle = 0;
  }
  Object.assign(state.players.get("p0")!, { x: 200, y: 200 });
  Object.assign(state.players.get("p1")!, { x: 540, y: 450 });
  Object.assign(state.players.get("p2")!, { x: 900, y: 700 });
  Object.assign(state.players.get("p3")!, { x: 600, y: 500 });
  state.bombs.set(99, {
    id: 99,
    ownerId: "p0",
    launchX: 500,
    launchY: 450,
    x: 600,
    y: 450,
    launchedTick: state.tick,
    landsAtTick: state.tick + 6,
    explodeAtTick: state.tick + 40,
    blastRange: 140,
    flightPath: [
      { x: 500, y: 450, angle: 0 },
      ...fixedFlightPath({ x: 600, y: 450 }),
    ],
  });
  step(state, new Map());
  assert.equal(
    state.players.get("p1")!.alive,
    true,
    "crossing the flight path is harmless",
  );
  state.tick += 4;
  Object.assign(state.players.get("p1")!, { x: 400, y: 450, trail: [] });
  Object.assign(state.players.get("p2")!, { x: 592.5, y: 450, trail: [] });
  step(state, new Map());
  assert.equal(state.players.get("p1")!.alive, true);
  assert.equal(
    state.players.get("p2")!.alive,
    false,
    "physical landing contact snipes",
  );
  assert.equal(
    state.players.get("p3")!.alive,
    true,
    "large preview is still harmless",
  );
  assert.equal(state.bombs.get(99)!.x, 600);
  assert.equal(state.blasts.length, 0);
});

function landingNearRider(offset: number) {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  for (const player of state.players.values()) player.trail = [];
  Object.assign(state.players.get("p0")!, { x: 200, y: 200, angle: 0 });
  Object.assign(state.players.get("p1")!, {
    x: 600,
    y: 450 + offset,
    angle: 0,
  });
  Object.assign(state.players.get("p2")!, { x: 1200, y: 700, angle: 0 });
  state.bombs.set(99, {
    id: 99,
    ownerId: "p0",
    launchX: 500,
    launchY: 450,
    x: 600,
    y: 450,
    launchedTick: state.tick - 5,
    landsAtTick: state.tick + 1,
    explodeAtTick: state.tick + 35,
    blastRange: 140,
    flightPath: Array.from({ length: 7 }, (_, i) => ({
      x: 500 + (i * 100) / 6,
      y: 450,
      angle: 0,
    })),
  });
  return state;
}
test("landing step never uses blast radius for contact damage", () => {
  for (const offset of [30, 50, 100, 135]) {
    const state = landingNearRider(offset);
    step(state, new Map());
    assert.equal(
      state.players.get("p1")!.alive,
      true,
      `landing preview at offset ${offset} is harmless`,
    );
    assert.equal(state.blasts.length, 0);
  }
});

test("shell persists beyond five seconds and permits another shot after cooldown", () => {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  owner.x = 500;
  owner.y = 450;
  owner.angle = 0;
  state.pickups = [
    {
      id: 999,
      type: "shell",
      x: owner.x,
      y: owner.y,
    },
  ];
  step(state, new Map());
  assert.equal(isArmed(owner, "shell"), true);
  setArmed(owner, "five", true);
  step(
    state,
    inputs(["p0", { bomb: true, bombCommands: [{ action: "press" }] }]),
  );
  step(
    state,
    inputs(["p0", { bomb: false, bombCommands: [{ action: "release" }] }]),
  );
  assert.equal(state.bombs.size, 5, "Five fans the shell out");
  for (const extra of [...state.bombs.values()].filter(
    (_, index) => index !== 2,
  ))
    state.bombs.delete(extra.id);
  const shell = [...state.bombs.values()][0]!;
  assert.ok(shell.shell);
  assert.equal(shell.explodeAtTick, Number.MAX_SAFE_INTEGER);
  assert.equal(isArmed(owner, "shell"), false);
  assert.equal(isArmed(owner, "five"), false);
  const snap = toView(state).bombs[0]!;
  assert.equal(snap.shell!.vx, 450);
  snap.shell!.vx = -2;
  assert.equal(shell.shell!.vx, 450);
  shell.x = 800;
  shell.y = 700;
  state.tick += 200;
  shell.explodeAtTick = state.tick - 1;
  shell.landsAtTick = state.tick - 1;
  step(state, new Map());
  assert.ok(state.bombs.has(shell.id));
  assert.equal(state.blasts.length, 0);
  step(
    state,
    inputs(["p0", { bomb: true, bombCommands: [{ action: "press" }] }]),
  );
  assert.notEqual(owner.bombChargeStartedTick, undefined);
  step(
    state,
    inputs(["p0", { bomb: false, bombCommands: [{ action: "release" }] }]),
  );
  assert.equal(
    state.bombs.size,
    2,
    "the spent Five no longer widens the next pull",
  );
});
function shellAtRider({ shield }: { shield: boolean }) {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  Object.assign(state.players.get("p0")!, { x: 200, y: 200 });
  Object.assign(state.players.get("p1")!, {
    x: 535,
    y: 450,
    angle: 0,
    shielded: shield,
  });
  Object.assign(state.players.get("p2")!, { x: 1200, y: 700 });
  for (const player of state.players.values()) player.trail = [];
  state.bombs.set(99, {
    id: 99,
    ownerId: "p0",
    launchX: 500,
    launchY: 450,
    x: 500,
    y: 450,
    launchedTick: state.tick - 1,
    landsAtTick: state.tick + 100,
    explodeAtTick: state.tick + 100,
    blastRange: 0,
    flightPath: [],
    shell: { vx: 450, vy: 0 },
  });
  return state;
}
test("shell body hits once, shield absorbs it, and no blast radius is produced", () => {
  for (const shield of [false, true]) {
    const state = shellAtRider({ shield });
    step(state, new Map());
    assert.equal(state.players.get("p1")!.alive, shield);
    assert.equal(state.bombs.size, 0);
    assert.equal(state.players.get("p1")!.shielded, false);
    assert.equal(state.blasts.length, 0);
  }
});

test("power changes only future shots, preserves fuse timing and resets next round", () => {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  Object.assign(owner, { x: 400, y: 450, angle: 0, trail: [] });
  const other = state.players.get("p1")!;
  Object.assign(other, { x: 1000, y: 700, angle: 0, trail: [] });
  const deadline = state.tick + BOMB_FUSE_TICKS;
  owner.bombReadyAtTick = state.tick + BOMB_COOLDOWN_TICKS;
  const reloadDeadline = owner.bombReadyAtTick;
  state.bombs.set(99, {
    id: 99,
    ownerId: owner.id,
    x: 700,
    y: 200,
    launchX: 700,
    launchY: 200,
    launchedTick: state.tick,
    landsAtTick: state.tick,
    explodeAtTick: deadline,
    blastRange: BOMB_BLAST_RANGE,
    flightPath: fixedFlightPath({ x: 700, y: 200 }),
  });
  for (let count = 1; count <= 6; count++) {
    state.pickups = [
      {
        id: 100 + count,
        type: "power",
        x: owner.x,
        y: owner.y,
      },
    ];
    step(state, new Map());
    assert.equal(owner.powerPickups, count);
    assert.equal(state.bombs.get(99)!.explodeAtTick, deadline);
    assert.equal(state.bombs.get(99)!.blastRange, BOMB_BLAST_RANGE);
    assert.equal(
      owner.bombReadyAtTick,
      reloadDeadline,
      "collecting does not rewrite a running reload",
    );
    assert.equal(owner.reloadDurationTicks, BOMB_COOLDOWN_TICKS);
    assert.ok(powerBlastRadius(count) > powerBlastRadius(count - 1));
    assert.ok(powerReloadTicks(count) < BOMB_COOLDOWN_TICKS);
  }
  state.bombs.clear();
  owner.bombReadyAtTick = state.tick;
  setArmed(owner, "triple", true);
  step(
    state,
    inputs(
      ["p0", { bomb: true, bombCommands: [{ action: "press" }] }],
      ["p1", { bomb: true, bombCommands: [{ action: "press" }] }],
    ),
  );
  step(
    state,
    inputs(
      ["p0", { bomb: false, bombCommands: [{ action: "release" }] }],
      ["p1", { bomb: false, bombCommands: [{ action: "release" }] }],
    ),
  );
  const bombs = [...state.bombs.values()];
  assert.equal(bombs.filter((bomb) => bomb.ownerId === owner.id).length, 3);
  assert.ok(
    bombs.every(
      (bomb) => bomb.explodeAtTick - bomb.launchedTick === BOMB_FUSE_TICKS,
    ),
  );
  assert.ok(
    bombs
      .filter((bomb) => bomb.ownerId === owner.id)
      .every(
        (bomb) => bomb.blastRange === powerBlastRadius(owner.powerPickups),
      ),
  );
  assert.equal(
    bombs.find((bomb) => bomb.ownerId === other.id)!.blastRange,
    BOMB_BLAST_RANGE,
  );
  assert.equal(
    toView(state).players.find((player) => player.id === owner.id)!
      .powerPickups,
    6,
  );
  eliminatePlayer(state, "p1");
  eliminatePlayer(state, "p2");
  step(state, new Map());
  state.tick = state.phaseEndsAtTick!;
  startNextRound(state);
  assert.equal(owner.powerPickups, 0);
  assert.equal(owner.reloadDurationTicks, BOMB_COOLDOWN_TICKS);
});

test("live shell bounces off a rider trail without damage or resetting its lifetime", () => {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  Object.assign(state.players.get("p0")!, { x: 200, y: 200, trail: [] });
  Object.assign(state.players.get("p1")!, { x: 1200, y: 700, trail: [] });
  Object.assign(state.players.get("p2")!, { x: 1000, y: 300, trail: [] });
  const tail = {
    x1: 536,
    y1: 300,
    x2: 536,
    y2: 600,
    createdTick: state.tick,
    expiresAtTick: state.tick + 150,
  };
  state.players.get("p1")!.trail = [tail];
  const expires = state.tick + 90;
  state.bombs.set(99, {
    id: 99,
    ownerId: "p0",
    x: 500,
    y: 450,
    launchX: 500,
    launchY: 450,
    launchedTick: state.tick - 10,
    landsAtTick: expires,
    explodeAtTick: expires,
    blastRange: 0,
    flightPath: [],
    shell: { vx: 450, vy: 0 },
  });
  step(state, new Map());
  const shell = state.bombs.get(99)!;
  assert.equal(shell.shell!.vx, -450);
  assert.ok(shell.x < 519);
  assert.equal(shell.explodeAtTick, expires);
  assert.deepEqual(
    state.players.get("p1")!.trail.find((segment) => segment.x1 === 536),
    tail,
  );
  assert.equal(state.blasts.length, 0);
});

test("a landed bomb blast clears nearby trails", () => {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  Object.assign(state.players.get("p0")!, {
    x: 200,
    y: 200,
    angle: 0,
    trail: [],
  });
  Object.assign(state.players.get("p1")!, {
    x: 900,
    y: 450,
    angle: 0,
    trail: [],
  });
  Object.assign(state.players.get("p2")!, {
    x: 1200,
    y: 800,
    angle: 0,
    trail: [
      {
        x1: 905,
        y1: 470,
        x2: 905,
        y2: 480,
        createdTick: state.tick,
        expiresAtTick: state.tick + 100,
      },
    ],
  });
  state.bombs.set(99, {
    id: 99,
    ownerId: "p0",
    flightPath: [],
    x: 900,
    y: 450,
    launchX: 900,
    launchY: 450,
    launchedTick: state.tick - 10,
    landsAtTick: state.tick - 1,
    explodeAtTick: state.tick,
    blastRange: 32,
  });
  const result = step(state, new Map());
  assert.ok(
    result.events.some(
      (event) => event.type === "explosion" && event.bombId === 99,
    ),
  );
  assert.equal(
    state.players.get("p2")!.trail.some((segment) => segment.y1 === 470),
    false,
  );
});
