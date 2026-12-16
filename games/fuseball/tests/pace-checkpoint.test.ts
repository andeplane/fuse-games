import test from "node:test";
import assert from "node:assert/strict";
import {
  CLOUD_SPEED_CORE,
  CLOUD_SPEED_EDGE,
  GOAL_FREEZE_STEPS,
  GOAL_TICKS,
  MAPS,
  MIN_SPEED,
  SLOW_HOLD_TICKS,
  SPEED_FULL,
  ZAP_SPEED,
  ZAP_STEPS,
  decodeWorld,
  encodeWorld,
  paceTick,
  stepWorld,
  type World,
} from "../src/engine/index.js";
import { fresh, playing } from "./fixtures/world.js";
import { tickAt, clearOf, scoreFor } from "./fixtures/pace.js";
/** Where the pace sits in an encoded world: `[speed, budget, linger, freeze]`, the last field. */
const PACE = 12,
  PHASE_STEPS = 4;

test("the pace is checkpointed: a world decoded at any point of a slow passage plays on step for step", () => {
  const world = playing("gridlock"),
    cloud = MAPS.gridlock.clouds[0]!,
    away = clearOf("gridlock"),
    copies: World[] = [];
  const check = (x: number, y: number) => {
    tickAt(world, x, y);
    const fields = encodeWorld(world),
      copy = decodeWorld(JSON.parse(JSON.stringify(fields)));
    assert.ok(copy, `speed ${world.speed}, budget ${world.budget}`);
    assert.deepEqual(copy, world);
    for (const each of copies) {
      tickAt(each, x, y);
      assert.deepEqual(each, world, "a restored world keeps the same pace");
    }
    if (copies.length < 12) copies.push(copy);
  };
  for (let i = 0; i < 15; i++) check(cloud.x, cloud.y);
  for (let i = 0; i < 15; i++) check(away.x, away.y);
  for (let i = 0; i < 6; i++) check(cloud.x + cloud.r - 2, cloud.y);

  // Through a goal: the freeze and the slow zap round-trip too.
  scoreFor(world, 0);
  for (let tick = 0; tick <= GOAL_TICKS; tick++) {
    for (let left = paceTick(world); left > 0; left--)
      stepWorld(world, new Map());
    const copy = decodeWorld(encodeWorld(world));
    assert.deepEqual(copy, world, `tick ${tick} after the goal`);
  }
  assert.equal(world.phase, "countdown");
});

test("decoding refuses a pace out of range, or one the phase cannot have", () => {
  const altered = (world: World, change: (fields: unknown[]) => void) => {
    const fields = structuredClone(encodeWorld(world));
    change(fields);
    return decodeWorld(fields);
  };
  const pace = (world: World, at: number, value: unknown, why: string) =>
    assert.equal(
      altered(world, (f) => ((f[PACE] as unknown[])[at] = value)),
      undefined,
      why,
    );
  const SPEED = 0,
    BUDGET = 1,
    LINGER = 2,
    FREEZE = 3;

  const play = playing(),
    cloud = MAPS.gridlock.clouds[0]!;
  for (let i = 0; i < 5; i++) tickAt(play, cloud.x, cloud.y);
  assert.ok(
    altered(play, () => {}),
    "the sample itself is good",
  );
  for (const bad of [-1, 0.5, SPEED_FULL + 1, "256", null, -0])
    pace(play, SPEED, bad, `speed ${String(bad)}`);
  pace(play, SPEED, 0, "stopped in play");
  pace(play, SPEED, MIN_SPEED - 1, "too slow for a tick to run a step");
  pace(play, SPEED, CLOUD_SPEED_CORE - 1, "slower than any cloud makes it");
  for (const bad of [-1, SPEED_FULL, 1.5, null])
    pace(play, BUDGET, bad, `budget ${String(bad)}`);
  for (const bad of [-1, SLOW_HOLD_TICKS + 1, 0.5])
    pace(play, LINGER, bad, `linger ${String(bad)}`);
  pace(play, FREEZE, 1, "a freeze with no goal");
  pace(play, FREEZE, GOAL_FREEZE_STEPS + 1, "too long a freeze");
  for (const raw of [null, [], [256, 0, 0], [256, 0, 0, 0, 0], 256])
    assert.equal(
      altered(play, (f) => (f[PACE] = raw)),
      undefined,
      "a pace that is not four fields",
    );

  const waiting = fresh();
  pace(waiting, SPEED, CLOUD_SPEED_EDGE, "a slow countdown");
  pace(waiting, BUDGET, 1, "a countdown owed part of a step");
  pace(waiting, LINGER, 1, "a hold outside play");

  const frozen = playing();
  scoreFor(frozen, 0);
  stepWorld(frozen, new Map());
  assert.ok(altered(frozen, () => {}));
  pace(frozen, SPEED, ZAP_SPEED, "moving during the freeze");
  pace(frozen, BUDGET, 3, "the freeze owed part of a step");
  assert.equal(
    altered(frozen, (f) => (f[PHASE_STEPS] = ZAP_STEPS - 1)),
    undefined,
    "the zap running under the freeze",
  );

  const zap = playing();
  scoreFor(zap, 0);
  for (let i = 0; i <= GOAL_FREEZE_STEPS + 3; i++) stepWorld(zap, new Map());
  assert.equal(zap.phase, "zap");
  assert.ok(altered(zap, () => {}));
  pace(zap, SPEED, SPEED_FULL, "a zap at full speed");
  pace(zap, SPEED, 0, "a zap stopped with no freeze left");
});
