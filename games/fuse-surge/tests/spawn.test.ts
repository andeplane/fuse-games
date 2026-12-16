import test from "node:test";
import assert from "node:assert/strict";
import { EVERY_LANE, TALL, stepWorld } from "../src/engine/index.js";
import { xorshift } from "../src/engine/math.js";
import { TALL_REST } from "../src/engine/tuning.js";
import { playing } from "./fixtures/world.js";

test("an announced tall surge skips the boss and height rolls, then schedules the next gap", () => {
  const world = playing({ boss: true, double: true, tall: true });
  world.nextSpawn = 0;
  world.tallNext = true;
  world.run = 2;
  world.nextId = 0x7fff_ffff;
  const before = world.rng;
  stepWorld(world, []);
  assert.equal(world.surges.length, 1);
  assert.equal(world.surges[0]?.kind, TALL);
  assert.equal(world.surges[0]?.lane, EVERY_LANE);
  assert.equal(world.surges[0]?.flip, false);
  assert.equal(world.run, 0);
  assert.equal(world.nextId, 1);
  assert.equal(world.tallNext, false);
  assert.ok(world.nextSpawn >= TALL_REST);
  // Only the next tall choice and the gap jitter advance the stream.
  assert.equal(world.rng, xorshift(xorshift(before)));
});
