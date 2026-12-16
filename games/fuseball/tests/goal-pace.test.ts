import test from "node:test";
import assert from "node:assert/strict";
import {
  GOAL_FREEZE_STEPS,
  GOAL_TICKS,
  MAPS,
  RIGHT,
  SPEED_FULL,
  STEPS_PER_TICK,
  TICKS_PER_SECOND,
  ZAP_SPEED,
  ZAP_STEPS,
  paceTick,
  stepWorld,
  toView,
} from "../src/engine/index.js";
import { held, place, playing } from "./fixtures/world.js";
import { tickAt, scoreFor } from "./fixtures/pace.js";
const seconds = (ticks: number) => ticks / TICKS_PER_SECOND;
test("a goal freezes the arena for 1.3 s, then the zap runs at a quarter speed for 4.7 s", () => {
  const world = playing();
  place(world, 0, 200, 200);
  scoreFor(world, 0);
  const inputs = held(RIGHT);
  let count = paceTick(world);
  for (let left = count; left > 0; left--) stepWorld(world, inputs);
  assert.equal(world.phase, "zap");
  assert.equal(world.speed, 0);
  assert.ok(toView(world).frozen);
  assert.equal(toView(world).speed, 0);
  assert.ok(world.freeze > GOAL_FREEZE_STEPS - STEPS_PER_TICK);

  // The freeze: the clock runs, nothing moves.
  const frozen = { ...world.riders[0] },
    ball = { ...world.ball };
  let freezeTicks = 0;
  while (world.freeze > 0) {
    count = paceTick(world);
    assert.ok(count >= 1 && count <= STEPS_PER_TICK);
    for (let left = count; left > 0; left--) stepWorld(world, inputs);
    freezeTicks++;
    if (world.freeze > 0) assert.equal(world.speed, 0);
  }
  assert.equal(freezeTicks, 26);
  assert.ok(Math.abs(seconds(freezeTicks) - 1.3) < 0.01);
  assert.deepEqual(
    { ...world.riders[0], prev: 0 },
    { ...frozen, prev: 0 },
    "the scorer did not move",
  );
  assert.deepEqual(world.ball, ball);
  assert.equal(world.phaseSteps, ZAP_STEPS, "the zap has not begun");

  // The beam: a quarter speed, one or two steps a tick, and the scorer moves again.
  assert.equal(world.speed, ZAP_SPEED);
  assert.ok(!toView(world).frozen);
  let zapTicks = 0;
  const from = world.riders[0].x;
  while (world.phase === "zap") {
    count = paceTick(world);
    assert.equal(world.speed, ZAP_SPEED);
    assert.ok(count === 1 || count === 2, `${count} steps`);
    for (let left = count; left > 0; left--) stepWorld(world, inputs);
    zapTicks++;
  }
  assert.equal(zapTicks, 94);
  assert.ok(Math.abs(seconds(zapTicks) - 4.7) < 0.01);
  assert.equal(freezeTicks + zapTicks, GOAL_TICKS);
  assert.equal(world.phase, "countdown");
  assert.equal(world.speed, SPEED_FULL, "the countdown is at full speed");
  assert.equal(world.budget, 0);
  assert.notEqual(from, world.riders[0].x);
});

test("a goal scored out of slow motion drops the hold, and the next point starts at full speed", () => {
  const world = playing("gridlock"),
    cloud = MAPS.gridlock.clouds[0]!;
  for (let i = 0; i < 20; i++) tickAt(world, cloud.x, cloud.y);
  assert.ok(world.speed < SPEED_FULL && world.linger > 0);
  scoreFor(world, 1);
  for (let left = paceTick(world); left > 0; left--)
    stepWorld(world, new Map());
  assert.equal(world.phase, "zap");
  assert.deepEqual(
    [world.speed, world.budget, world.linger],
    [0, 0, 0],
    "frozen, nothing carried",
  );
  for (let tick = 0; tick < GOAL_TICKS; tick++)
    for (let left = paceTick(world); left > 0; left--)
      stepWorld(world, new Map());
  assert.equal(world.phase, "countdown");
  assert.equal(world.speed, SPEED_FULL);
});
