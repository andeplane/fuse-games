import test from "node:test";
import assert from "node:assert/strict";
import {
  COUNTDOWN_STEPS,
  GOAL_STEPS,
  TARGET,
  createWorld,
  decodeWorld,
  encodeWorld,
  stepWorld,
  toView,
  winnerOf,
} from "../src/engine/index.js";
import { SUB } from "../src/engine/math.js";
import { ids, playing, ballInGoal } from "./fixtures/teams.js";
test("a goal is the side's: every rider of the other side is zapped, and the rider who sent it is credited", () => {
  const world = playing(6);
  // Rider 2 (left side) was the last to touch it, and it falls into the left side's goal.
  world.ball.touch = 2;
  ballInGoal(world, 0);
  stepWorld(world, new Map());
  assert.equal(world.phase, "zap");
  assert.deepEqual(world.score, [1, 0]);
  assert.deepEqual(
    world.riders.map((rider) => rider.zapped),
    [false, true, false, true, false, true],
  );
  assert.deepEqual(
    world.riders.map((rider) => rider.goals),
    [0, 0, 1, 0, 0, 0],
  );
  const seen = toView(world);
  assert.equal(seen.lastScorer, 0);
  assert.equal(seen.ball.touch, 0, "the view names the side that sent it");
  assert.ok(decodeWorld(encodeWorld(world)), "a zap checkpoints");
  for (let step = 0; step < GOAL_STEPS; step++) stepWorld(world, new Map());
  assert.equal(world.phase, "countdown");
  assert.ok(world.riders.every((rider) => !rider.zapped));

  // An own goal is the rider's who sent it, and the point still goes to the goal's side.
  while (world.phase === "countdown") stepWorld(world, new Map());
  world.ball.touch = 5;
  ballInGoal(world, 0);
  stepWorld(world, new Map());
  assert.deepEqual(world.score, [2, 0]);
  assert.equal(world.riders[5]!.ownGoals, 1);
  // Sent by nobody: the side's first rider has it.
  for (let step = 0; step < GOAL_STEPS + COUNTDOWN_STEPS; step++)
    stepWorld(world, new Map());
  world.ball.touch = -1;
  ballInGoal(world, 0);
  stepWorld(world, new Map());
  assert.equal(world.riders[0].goals, 1);
  assert.equal(world.score[0], TARGET);
  for (let step = 0; step < GOAL_STEPS; step++) stepWorld(world, new Map());
  assert.equal(world.phase, "over");
  assert.equal(winnerOf(world), 0);
  assert.ok(decodeWorld(encodeWorld(world)));
});

test("riders of one side pass through each other's bubbles; the other side's pop or stop them", () => {
  const world = playing(4);
  const [a, b, mate] = world.riders;
  for (const [index, bubble] of world.bubbles.entries())
    Object.assign(bubble, {
      active: index === 0,
      x: 480 * SUB,
      y: 300 * SUB,
      hard: false,
    });
  const at = (rider: (typeof world.riders)[number]) =>
    Object.assign(rider, {
      x: 480 * SUB,
      y: 300 * SUB,
      vx: 0,
      vy: 0,
      grounded: false,
    });
  at(mate!);
  stepWorld(world, new Map());
  assert.ok(world.bubbles[0].active, "a team mate does not pop it");
  assert.equal(mate!.pops, 0);
  mate!.x = 100 * SUB;
  at(b);
  stepWorld(world, new Map());
  assert.ok(!world.bubbles[0].active, "the other side pops it");
  assert.equal(b.pops, 1);
  assert.equal(a.pops, 0);
});

test("the checkpoint refuses a team world that does not add up", () => {
  const world = playing(4, "uplink");
  const sound = encodeWorld(world);
  assert.deepEqual(encodeWorld(decodeWorld(sound)!), sound);
  const damaged = (change: (fields: unknown[]) => void) => {
    const fields = structuredClone(sound);
    change(fields);
    return decodeWorld(fields);
  };
  const riders = (fields: unknown[]) => fields[9] as unknown[][],
    bubbles = (fields: unknown[]) => fields[10] as unknown[][];
  assert.equal(
    damaged((f) => riders(f).pop()),
    undefined,
    "three riders",
  );
  assert.equal(
    damaged((f) => bubbles(f).pop()),
    undefined,
    "a rider with no bubble",
  );
  assert.equal(
    damaged((f) => {
      riders(f).push(...structuredClone(riders(f)));
      bubbles(f).push(...structuredClone(bubbles(f)));
    }),
    undefined,
    "eight riders",
  );
  assert.equal(
    damaged((f) => (riders(f)[3]![0] = riders(f)[0]![0])),
    undefined,
    "one id twice",
  );
  assert.equal(
    damaged((f) => ((f[11] as unknown[])[6] = 4)),
    undefined,
    "a touch by a rider who is not there",
  );
  assert.ok(damaged((f) => ((f[11] as unknown[])[6] = 3)));
  assert.equal(
    damaged((f) => (riders(f)[2]![12] = 1)),
    undefined,
    "a goal the board does not show",
  );
  assert.equal(
    damaged((f) => (riders(f)[2]![1] = 961 * SUB)),
    undefined,
    "a rider past the arena's edge",
  );
  assert.equal(
    damaged((f) => (f[1] = 200)),
    undefined,
    "an arena unknown",
  );
  // A duel arena never carries more than two.
  const duel = encodeWorld(createWorld("gridlock", ids(2)));
  (duel[9] as unknown[]).push(...structuredClone(duel[9] as unknown[]));
  (duel[10] as unknown[]).push(...structuredClone(duel[10] as unknown[]));
  assert.equal(decodeWorld(duel), undefined);
});

/** One log tick of a world with every rider a bot. */
