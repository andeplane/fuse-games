import {
  DUCK,
  JUMP,
  createWorld,
  DEFAULT_RULES,
  isHits,
  isInput,
  isPace,
  isPlayerCount,
  isSeconds,
  isTarget,
} from "../src/engine/index.js";
import { A, B } from "./fixtures/world.js";

import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/engine/tuning.js";
import * as basics from "../src/basics.js";

test("the constants the service reads are the engine's", () => {
  assert.equal(basics.CAPACITY, T.CAPACITY);
  assert.equal(basics.MIN_RIDERS, T.MIN_RIDERS);
  assert.equal(basics.MAX_TARGET, T.MAX_TARGET);
  assert.equal(basics.MOST_DODGES, T.MOST_DODGES);
  assert.equal(basics.MOST_TAKEN, T.MOST_TAKEN);
});

test("a match takes two to five riders and settings within their bounds", () => {
  assert.throws(() => createWorld([A], DEFAULT_RULES, 1), /two to five/);
  assert.throws(
    () => createWorld(["1", "2", "3", "4", "5", "6"], DEFAULT_RULES, 1),
    /two to five/,
  );
  assert.ok(isPlayerCount(2));
  assert.ok(isPlayerCount(5));
  assert.equal(isPlayerCount(2.5), false);
  assert.ok(isHits(1));
  assert.ok(isHits(9));
  assert.equal(isHits(0), false);
  assert.equal(isHits(10), false);
  assert.equal(isHits("3"), false);
  assert.ok(isSeconds(10));
  assert.ok(isSeconds(300));
  assert.equal(isSeconds(9), false);
  assert.equal(isSeconds(60.5), false);
  assert.ok(isTarget(1));
  assert.ok(isTarget(5));
  assert.equal(isTarget(6), false);
  assert.ok(isPace(0));
  assert.ok(isPace(2));
  assert.equal(isPace(3), false);
  assert.ok(isInput(JUMP | DUCK));
  assert.equal(isInput(4), false);
  assert.equal(isInput(-1), false);
  assert.equal(isInput(1.5), false);
  // A zero seed still seeds the generator.
  assert.equal(createWorld([A, B], DEFAULT_RULES, 0).rng, 1);
});
