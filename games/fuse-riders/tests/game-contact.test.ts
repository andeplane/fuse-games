import assert from "node:assert/strict";
import test from "node:test";
import { BOMB_FLIGHT_TICKS } from "../src/engine/bomb-launch.ts";
import {
  BOMB_FUSE_TICKS,
  BLAST_VISIBLE_TICKS,
  SELF_TRAIL_GRACE_TICKS,
  TRAIL_LIFETIME_TICKS,
} from "../src/engine/tuning.ts";
import { step } from "../src/engine/game.ts";
import { toView } from "../src/engine/view.ts";
import { setDeadlines } from "./fixtures/rider-state.ts";
import {
  fixedFlightPath,
  gameWithPlayers,
  enterPlaying,
} from "./fixtures/match-state.ts";

test("trail segments remain active until their expiry tick", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const owner = state.players.get("p0")!;
  const createdTick = state.tick - TRAIL_LIFETIME_TICKS + 2;
  owner.trail = [
    {
      x1: 50,
      y1: 50,
      x2: 60,
      y2: 50,
      createdTick,
      expiresAtTick: createdTick + TRAIL_LIFETIME_TICKS,
    },
  ];
  step(state, new Map());
  assert.ok(owner.trail.some((segment) => segment.x1 === 50));
  step(state, new Map());
  assert.ok(!owner.trail.some((segment) => segment.x1 === 50));
});

test("a due blast removes an intersecting segment before trail collision", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const rider = state.players.get("p0")!;
  const owner = state.players.get("p1")!;
  rider.x = 500;
  rider.y = 350;
  rider.angle = 0;
  owner.x = 900;
  owner.y = 600;
  owner.angle = 0;
  owner.trail = [
    {
      x1: 504,
      y1: 350,
      x2: 700,
      y2: 350,
      createdTick: state.tick - SELF_TRAIL_GRACE_TICKS,
      expiresAtTick: state.tick + 100,
    },
  ];
  state.bombs.set(99, {
    id: 99,
    ownerId: "p1",
    launchX: 700,
    launchY: 350,
    x: 700,
    y: 350,
    launchedTick: state.tick - BOMB_FUSE_TICKS,
    landsAtTick: state.tick - BOMB_FUSE_TICKS + BOMB_FLIGHT_TICKS,
    flightPath: fixedFlightPath({ x: 700, y: 350 }),
    explodeAtTick: state.tick + 1,
    blastRange: 150,
  });

  const result = step(state, new Map());
  assert.equal(
    rider.alive,
    true,
    "the newly cleared crossing is safe on the same tick",
  );
  assert.equal(
    owner.trail.some((segment) => segment.x1 === 504),
    false,
  );
  assert.ok(
    result.events.some(
      (event) => event.type === "explosion" && event.bombId === 99,
    ),
  );
});

test("swept movement stops at first contact with an old trail", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const rider = state.players.get("p0")!;
  const owner = state.players.get("p1")!;
  rider.x = 500;
  rider.y = 350;
  rider.angle = 0;
  owner.x = 900;
  owner.y = 600;
  owner.trail = [
    {
      x1: 510,
      y1: 300,
      x2: 510,
      y2: 400,
      createdTick: state.tick - SELF_TRAIL_GRACE_TICKS,
      expiresAtTick: state.tick + 100,
    },
  ];
  const result = step(state, new Map());
  assert.equal(rider.alive, false);
  assert.equal(
    state.matchStats.get("p0")!.survivalTicks,
    2,
    "the countdown transition tick and fatal tick both simulate movement",
  );
  assert.ok(Math.abs(rider.x - 504) < 1e-6);
  assert.ok(Math.abs(state.matchStats.get("p0")!.distanceUnits - 11.5) < 1e-6);
  assert.equal(
    rider.trail.at(-1)!.x2,
    rider.x,
    "the fatal trail reaches the impact pose",
  );
  assert.equal(state.matchStats.get("p0")!.deathsByCause.trail, 1);
  assert.equal(state.matchStats.get("p1")!.eliminations, 1);
  assert.equal(state.roundParticipants.get("p0")!.eliminatedAtTick, state.tick);
  assert.ok(
    result.events.some(
      (event) =>
        event.type === "playerEliminated" &&
        event.playerId === "p0" &&
        event.cause === "trail",
    ),
  );
});

test("recent self trail is ignored but becomes lethal at the exact grace boundary", () => {
  const recent = gameWithPlayers();
  enterPlaying(recent);
  const player = recent.players.get("p0")!;
  const other = recent.players.get("p1")!;
  player.x = 500;
  player.y = 350;
  player.angle = 0;
  other.x = 900;
  other.y = 600;
  player.trail = [
    {
      x1: 503,
      y1: 300,
      x2: 503,
      y2: 400,
      createdTick: recent.tick - SELF_TRAIL_GRACE_TICKS + 2,
      expiresAtTick: recent.tick + 100,
    },
  ];
  step(recent, new Map());
  assert.equal(player.alive, true);

  const old = gameWithPlayers();
  enterPlaying(old);
  const oldPlayer = old.players.get("p0")!;
  oldPlayer.x = 500;
  oldPlayer.y = 350;
  oldPlayer.angle = 0;
  old.players.get("p1")!.x = 900;
  old.players.get("p1")!.y = 600;
  oldPlayer.trail = [
    {
      x1: 503,
      y1: 300,
      x2: 503,
      y2: 400,
      createdTick: old.tick - SELF_TRAIL_GRACE_TICKS + 1,
      expiresAtTick: old.tick + 100,
    },
  ];
  step(old, new Map());
  assert.equal(oldPlayer.alive, false);
});

function followCloseBehind({
  reversed,
  boosted,
}: {
  reversed: boolean;
  boosted: boolean;
}) {
  const state = gameWithPlayers();
  enterPlaying(state);
  const behind = reversed ? "p1" : "p0";
  const ahead = reversed ? "p0" : "p1";
  for (const [id, x] of [
    [behind, 500],
    [ahead, 520],
  ] as const) {
    Object.assign(state.players.get(id)!, {
      x,
      y: 350,
      angle: 0,
      trail: [],
    });
    setDeadlines(
      state.players.get(id)!,
      "nitro",
      boosted ? [state.tick + 10] : [],
    );
  }
  const result = step(state, new Map());
  assert.ok([...state.players.values()].every((player) => player.alive));
  assert.ok(
    Math.abs(state.players.get(ahead)!.x - state.players.get(behind)!.x - 20) <
      1e-9,
  );
  assert.equal(
    result.events.some((event) => event.type === "playerEliminated"),
    false,
  );
  assert.equal(state.phase, "playing");
}
test("following riders survive when their swept paths are close but their bodies stay apart in time", () => {
  for (const reversed of [false, true]) {
    for (const boosted of [false, true]) {
      followCloseBehind({ reversed, boosted });
    }
  }
});

function crossingRiders({ reversed }: { reversed: boolean }) {
  const state = gameWithPlayers();
  enterPlaying(state);
  const owner = state.players.get(reversed ? "p1" : "p0")!;
  const crossing = state.players.get(reversed ? "p0" : "p1")!;
  Object.assign(owner, {
    x: 500,
    y: 350,
    angle: 0,
    trail: [
      {
        x1: 480,
        y1: 350,
        x2: 500,
        y2: 350,
        createdTick: state.tick,
        expiresAtTick: state.tick + 100,
      },
    ],
  });
  Object.assign(crossing, { x: 490, y: 338, angle: Math.PI / 2, trail: [] });
  return { state, owner, crossing };
}
test("a rider crossing behind another hits only the existing trail, without killing its owner", () => {
  for (const reversed of [false, true]) {
    const { state, owner, crossing } = crossingRiders({ reversed });
    const result = step(state, new Map());
    assert.equal(owner.alive, true);
    assert.equal(crossing.alive, false);
    assert.equal(state.roundWinnerId, owner.id);
    assert.deepEqual(
      result.events.filter((event) => event.type === "playerEliminated"),
      [{ type: "playerEliminated", playerId: crossing.id, cause: "trail" }],
    );
    assert.equal(state.matchStats.get(owner.id)!.eliminations, 1);
  }
});

test("rider body contact includes tangency but excludes a near miss", () => {
  for (const separation of [6, 6.001]) {
    const state = gameWithPlayers();
    enterPlaying(state);
    Object.assign(state.players.get("p0")!, {
      x: 500,
      y: 350,
      angle: 0,
      trail: [],
    });
    Object.assign(state.players.get("p1")!, {
      x: 507.5,
      y: 350 + separation,
      angle: Math.PI,
      trail: [],
    });
    step(state, new Map());
    assert.ok(
      [...state.players.values()].every(
        (player) => player.alive === separation > 6,
      ),
    );
  }
});

function trailAtDistance(gap: number) {
  const state = gameWithPlayers();
  enterPlaying(state);
  const rider = state.players.get("p0")!;
  const other = state.players.get("p1")!;
  Object.assign(rider, { x: 500, y: 350 + gap, angle: 0, trail: [] });
  Object.assign(other, {
    x: 900,
    y: 600,
    trail: [
      {
        x1: 450,
        y1: 350,
        x2: 600,
        y2: 350,
        createdTick: state.tick,
        expiresAtTick: state.tick + 100,
      },
    ],
  });
  return { state, rider };
}
test("trail-width heads can skim a trail, while exact edge contact still kills", () => {
  for (const gap of [6, 6.001, 9]) {
    const { state, rider } = trailAtDistance(gap);
    step(state, new Map());
    assert.equal(rider.alive, gap > 6);
    if (gap === 6) {
      assert.equal(
        rider.x,
        500,
        "contact at tick start does not advance the corpse",
      );
      assert.equal(
        rider.trail.length,
        0,
        "zero travel does not leave a zero-length segment",
      );
    }
  }
});

function firstContact(positions: number[]) {
  const state = gameWithPlayers();
  enterPlaying(state);
  const rider = state.players.get("p0")!;
  Object.assign(rider, { x: 500, y: 350, angle: 0, trail: [] });
  Object.assign(state.players.get("p1")!, {
    x: 900,
    y: 600,
    trail: positions.map((x) => ({
      x1: x,
      y1: 300,
      x2: x,
      y2: 400,
      createdTick: state.tick,
      expiresAtTick: state.tick + 100,
    })),
  });
  step(state, new Map());
  const dead = toView(state).players.find((player) => player.id === rider.id)!;
  return { state, dead };
}
test("fatal trail ends at the nearest contact regardless of trail array order", () => {
  for (const positions of [
    [511, 513],
    [513, 511],
  ]) {
    const { state, dead } = firstContact(positions);
    assert.equal(dead.alive, false);
    assert.ok(Math.abs(dead.x - 505) < 1e-6);
    assert.equal(dead.y, 350);
    assert.deepEqual(dead.trail, [
      {
        x1: 500,
        y1: 350,
        x2: dead.x,
        y2: 350,
        createdTick: state.tick,
        expiresAtTick: state.tick + TRAIL_LIFETIME_TICKS,
        detached: { id: 1, decayStartTick: state.tick + 60 },
      },
    ]);
  }
});

test("a crash at a rounded trail endpoint records the contact instead of the previous tick", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const rider = state.players.get("p0")!;
  Object.assign(rider, { x: 500, y: 350, angle: 0, trail: [] });
  Object.assign(state.players.get("p1")!, {
    x: 900,
    y: 600,
    trail: [
      {
        x1: 510,
        y1: 353,
        x2: 510,
        y2: 400,
        createdTick: state.tick,
        expiresAtTick: state.tick + 100,
      },
    ],
  });
  step(state, new Map());
  assert.equal(rider.alive, false);
  assert.ok(Math.abs(Math.hypot(rider.x - 510, rider.y - 353) - 6) < 1e-6);
  assert.equal(rider.trail.at(-1)!.x2, rider.x);
});

// The tangency case above pins how wide contact is. This one pins that it is measured at matching times, which
// nothing else still catches: once #202 narrowed contact to the trail head, the older following-riders case cleared
// the threshold on the old path-vs-path comparison too, so reverting to it no longer fails anything. These two ride
// abreast 6.5 apart -- never touching -- but their paths lie along the same line, so a path-against-path test reads
// them as zero apart and kills both. Written out rather than derived from RIDER_CONTACT_RADIUS: a distance that
// follows the constant cannot notice the constant moving.
test("riders abreast just outside contact survive, though their paths overlap in space", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const left = state.players.get("p0")!;
  const right = state.players.get("p1")!;
  left.x = 500;
  left.y = 350;
  left.angle = 0;
  left.trail = [];
  right.x = 506.5;
  right.y = 350;
  right.angle = 0;
  right.trail = [];
  const result = step(state, new Map());
  assert.deepEqual(
    result.events.filter((event) => event.type === "playerEliminated"),
    [],
    "a 6.5 gap is outside the 6-unit contact width at every instant",
  );
  assert.ok(left.alive && right.alive);
});

test("head-on swept rider collision eliminates both and produces a draw", () => {
  const state = gameWithPlayers();
  enterPlaying(state);
  const left = state.players.get("p0")!;
  const right = state.players.get("p1")!;
  left.x = 500;
  left.y = 350;
  left.angle = 0;
  left.trail = [];
  right.x = 520;
  right.y = 350;
  right.angle = Math.PI;
  right.trail = [];
  const result = step(state, new Map());
  assert.equal(left.alive, false);
  assert.equal(right.alive, false);
  assert.ok(Math.abs(left.x - 507) < 1e-6);
  assert.ok(Math.abs(right.x - 513) < 1e-6);
  assert.equal(left.trail.at(-1)!.x2, left.x);
  assert.equal(right.trail.at(-1)!.x2, right.x);
  assert.equal(state.roundParticipants.get("p0")!.eliminatedAtTick, state.tick);
  assert.equal(state.roundParticipants.get("p1")!.eliminatedAtTick, state.tick);
  assert.equal(state.phase, "roundOver");
  assert.equal(state.roundWinnerId, undefined);
  assert.deepEqual(
    result.events
      .filter((event) => event.type === "playerEliminated")
      .map((event) => event.playerId)
      .sort(),
    ["p0", "p1"],
  );
  assert.ok(
    result.events.some(
      (event) => event.type === "roundEnded" && event.winnerId === undefined,
    ),
  );
  // Everybody dying to each other is a highlight moment: it is announced before the round ends (ADR 043/044).
  assert.deepEqual(
    result.events.map((event) => event.type),
    ["playerEliminated", "playerEliminated", "moment", "roundEnded"],
  );
  assert.ok(
    state.roundPlacements.every(
      (placement) => placement.place === 1 && placement.scoreUnits === 0,
    ),
  );
  assert.equal(state.matchStats.get("p0")!.eliminations, 1);
  assert.equal(state.matchStats.get("p1")!.eliminations, 1);
  assert.ok(
    [...state.matchStats.values()].every(
      (entry) => entry.roundsDrawn === 1 && entry.deathsByCause.rider === 1,
    ),
  );
});

test("wall and explosion causes are authoritative, clipped, and blast visuals expire exactly", () => {
  const wall = gameWithPlayers();
  enterPlaying(wall);
  const doomed = wall.players.get("p0")!;
  doomed.x = wall.boundaryInset + 7.1;
  doomed.y = 300;
  doomed.angle = Math.PI;
  wall.players.get("p1")!.x = 900;
  wall.players.get("p1")!.y = 600;
  const wallResult = step(wall, new Map());
  assert.ok(
    wallResult.events.some(
      (event) =>
        event.type === "playerEliminated" &&
        event.playerId === "p0" &&
        event.cause === "wall",
    ),
  );
  assert.equal(wall.roundParticipants.get("p0")!.eliminatedAtTick, wall.tick);
  assert.equal(wall.matchStats.get("p0")!.deathsByCause.wall, 1);

  const explosion = gameWithPlayers();
  enterPlaying(explosion);
  const target = explosion.players.get("p0")!;
  target.x = 30;
  target.y = 350;
  target.angle = 0;
  explosion.players.get("p1")!.x = 900;
  explosion.players.get("p1")!.y = 600;
  explosion.bombs.set(10, {
    id: 10,
    ownerId: "p1",
    launchX: 30,
    launchY: 350,
    x: 30,
    y: 350,
    launchedTick: 0,
    landsAtTick: 0,
    explodeAtTick: explosion.tick + 1,
    blastRange: 150,
    flightPath: fixedFlightPath({ x: 30, y: 350 }),
  });
  const blastResult = step(explosion, new Map());
  assert.ok(
    blastResult.events.some(
      (event) =>
        event.type === "playerEliminated" &&
        event.playerId === "p0" &&
        event.cause === "explosion",
    ),
  );
  assert.equal(
    explosion.roundParticipants.get("p0")!.eliminatedAtTick,
    explosion.tick,
  );
  assert.equal(explosion.matchStats.get("p0")!.deathsByCause.explosion, 1);
  assert.equal(explosion.matchStats.get("p1")!.eliminations, 1);
  assert.deepEqual(explosion.blasts[0]!.circle, { x: 30, y: 350, radius: 150 });
  for (let age = 1; age <= BLAST_VISIBLE_TICKS; age += 1) {
    step(explosion, new Map());
    assert.equal(explosion.blasts.length, age < BLAST_VISIBLE_TICKS ? 1 : 0);
  }
});

test("overlapping blast owners receive no speculative elimination credit", () => {
  const state = gameWithPlayers(3);
  enterPlaying(state);
  const target = state.players.get("p0")!;
  target.x = 500;
  target.y = 450;
  target.angle = 0;
  state.players.get("p1")!.x = 1200;
  state.players.get("p1")!.y = 200;
  state.players.get("p2")!.x = 1200;
  state.players.get("p2")!.y = 700;
  for (const [id, ownerId] of [
    [41, "p1"],
    [42, "p2"],
  ] as const) {
    state.bombs.set(id, {
      id,
      ownerId,
      shot: id,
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
    state.shots.push({
      shot: id,
      shooterId: ownerId,
      weapon: "bomb",
      elapsed: 0,
      bombs: 1,
      power: 0,
      extraBombs: 0,
      fuseLevel: 0,
      rangeLevel: 0,
      grip: false,
      kills: [],
    });
  }
  step(state, new Map());
  assert.equal(state.matchStats.get("p0")!.deathsByCause.explosion, 1);
  assert.equal(state.matchStats.get("p0")!.combat!.deaths.unknown, 1);
  assert.equal(state.matchStats.get("p0")!.combat!.deaths.bomb, 0);
  assert.equal(state.matchStats.get("p1")!.bombsExploded, 1);
  assert.equal(state.matchStats.get("p2")!.bombsExploded, 1);
  assert.equal(state.matchStats.get("p1")!.eliminations, 0);
  assert.equal(state.matchStats.get("p2")!.eliminations, 0);
});
