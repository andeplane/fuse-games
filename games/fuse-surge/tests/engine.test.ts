import {
  DUCK,
  HIGH,
  JUMP,
  LOW,
  clears,
  cloneWorld,
  footholdX,
  limitOf,
  secondsLeft,
  toView,
} from "../src/engine/index.js";
import { footholds } from "../src/engine/view-kit.js";
import { A, B, fresh, playing, steps, surge, until } from "./fixtures/world.js";

import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/engine/tuning.js";

test("a match opens on a three second countdown with everyone on the start line", () => {
  const world = fresh();
  assert.equal(world.phase, "ready");
  assert.deepEqual(
    world.riders.map((rider) => [rider.id, rider.x, rider.y, rider.hits]),
    [
      [A, T.START_X, 0, 0],
      [B, T.START_X, 0, 0],
    ],
  );
  steps(world, T.READY_STEPS - 1);
  assert.equal(world.phase, "ready");
  assert.equal(world.surges.length, 0, "nothing sweeps the deck yet");
  assert.equal(secondsLeft(toView(world).remaining), 1);
  steps(world, 1);
  assert.equal(world.phase, "play");
  assert.equal(toView(world).clock, limitOf(world.rules));
  assert.equal(secondsLeft(0), 0);
});

test("a held jump peaks near 145 px, a tap is a hop, and a press just before landing still jumps", () => {
  // Without the double jump, so a press in the air waits for the deck.
  const world = fresh({ double: false });
  let peak = 0;
  const flight = until(
    world,
    (w) => {
      peak = Math.max(peak, w.riders[0]!.y);
      return w.step > 0 && w.riders[0]!.y === 0;
    },
    200,
    JUMP,
  );
  assert.ok(peak > 140 * T.U && peak < 150 * T.U, `peak ${peak / T.U}`);
  assert.ok(flight > 80 && flight < 88, `flight ${flight}`);
  assert.equal(world.riders[1]!.y, 0, "the other rider stayed down");
  // Still held on landing: no second jump without a new press.
  steps(world, 3, JUMP);
  assert.equal(world.riders[0]!.y, 0);
  // A tap: jump held for one log tick, then let go.
  steps(world, 1, 0);
  steps(world, 6, JUMP);
  let hop = 0;
  until(world, (w) => {
    hop = Math.max(hop, w.riders[0]!.y);
    return w.riders[0]!.y === 0;
  });
  assert.ok(hop > T.LOW_TOP && hop < 90 * T.U, `hop ${hop / T.U}`);
  // Buffered: pressed in the air a few steps before the deck, it jumps on landing.
  steps(world, 1, JUMP);
  until(world, (w) => w.riders[0]!.vy < 0 && w.riders[0]!.y < 20 * T.U);
  steps(world, 1, 0);
  steps(world, 1, JUMP);
  const landed = until(world, (w) => w.riders[0]!.y === 0, 20, JUMP);
  assert.ok(landed >= 0);
  steps(world, 2, JUMP);
  assert.ok(world.riders[0]!.y > 0, "the buffered press took off again");
});

test("ducking is for the deck; in the air it is a dive that comes down hard", () => {
  const world = fresh();
  steps(world, 1, DUCK);
  assert.equal(world.riders[0]!.duck, true);
  steps(world, 1, 0);
  assert.equal(world.riders[0]!.duck, false);
  // Jump wins over duck on the deck.
  steps(world, 1, JUMP | DUCK);
  assert.ok(world.riders[0]!.y > 0 && !world.riders[0]!.duck);
  const twin = cloneWorld(world);
  steps(world, 20, JUMP);
  steps(twin, 20, JUMP);
  const floating = until(twin, (w) => w.riders[0]!.y === 0, 200, JUMP),
    diving = until(world, (w) => w.riders[0]!.y === 0, 200, DUCK);
  assert.ok(diving < floating / 2, `${diving} against ${floating}`);
  assert.equal(world.riders[0]!.duck, true, "it lands in the duck it held");
});

test("a low surge strikes feet on the deck and passes under a jump", () => {
  const world = playing();
  surge(world, LOW, 40);
  // A jumps in time; B stands.
  until(
    world,
    (w) => w.surges[0]!.hit !== 0 || w.surges[0]!.done === 3,
    400,
    JUMP,
  );
  const [a, b] = world.riders;
  assert.equal(a!.hits, 0);
  assert.equal(b!.hits, 1);
  assert.equal(world.surges[0]!.hit, 2);
  until(
    world,
    (w) => w.surges.length === 0 || w.surges[0]!.done === 3,
    400,
    JUMP,
  );
  assert.equal(a!.dodges, 1);
  assert.equal(a!.streak, 1);
  assert.equal(b!.dodges, 0);
  assert.equal(world.hitCounter, 1);
});

test("a high surge strikes anyone standing or jumping and passes over a duck", () => {
  const world = playing({}, [A, B, "rider-c"]);
  surge(world, HIGH, 40);
  until(world, (w) => w.surges[0]!.done === 7, 400, DUCK, 0, JUMP);
  assert.deepEqual(
    world.riders.map((rider) => rider.hits),
    [0, 1, 1],
  );
  const rider = world.riders[0]!;
  assert.ok(clears(rider, HIGH) && !clears(rider, LOW));
  assert.ok(!clears({ ...rider, duck: false }, HIGH));
});

test("a hit throws a rider one foothold back, safe while it reels and for a moment after", () => {
  const world = playing({ hits: 3 });
  surge(world, LOW, 30);
  until(world, (w) => w.riders[0]!.hits === 1);
  const rider = world.riders[0]!;
  assert.ok(rider.reel > 0);
  // A second surge right behind passes a reeling rider without a hit and without credit.
  surge(world, LOW, 10);
  until(world, (w) => w.riders[0]!.reel === 0, 400);
  assert.equal(rider.x, footholdX(1, 3));
  assert.ok(rider.x < T.START_X && rider.x > T.LAST_X);
  assert.equal(rider.grace, T.GRACE_STEPS);
  until(world, (w) => w.surges.every((each) => each.done === 3), 400);
  assert.equal(
    rider.hits,
    1,
    "the surge that crossed it while it reeled did not strike",
  );
  assert.equal(rider.dodges, 0, "nor did it count as a dodge");
  steps(world, T.GRACE_STEPS);
  assert.equal(rider.grace, 0);
  // What it holds while reeling does nothing.
  surge(world, HIGH, 30);
  until(world, (w) => w.riders[0]!.hits === 2);
  const y = rider.y;
  steps(world, 3, JUMP);
  assert.ok(rider.y <= y + 3 * T.POP_V, "no jump out of a reel");
  assert.equal(rider.x < footholdX(1, 3), true);
  assert.deepEqual(footholds(3), [600, 335, 70]);
  assert.deepEqual(footholds(1), [600]);
  assert.equal(footholdX(5, 3), T.OUT_X);
});

test("the last hit knocks a rider off the edge and into the pit", () => {
  const world = playing({ hits: 1 }, [A, B, "rider-c"]);
  surge(world, HIGH, 30);
  until(world, (w) => w.riders[1]!.out, 400, DUCK, 0, DUCK);
  const rider = world.riders[1]!;
  assert.equal(world.phase, "play", "two are still up");
  until(world, (w) => w.riders[1]!.y === -T.FALL_DEPTH, 2000, DUCK, JUMP, DUCK);
  assert.equal(rider.x, T.OUT_X);
  assert.equal(rider.vy, 0);
  const view = toView(world).riders[1]!;
  assert.ok(view.out && view.y < 0 && view.x < 0);
  // It lies where it fell, whatever it holds.
  steps(world, 5, 0, JUMP, 0);
  assert.equal(rider.y, -T.FALL_DEPTH);
});

test("five clean dodges in a row win a foothold back, unless the match turned that off", () => {
  for (const recover of [true, false]) {
    // At the frantic pace a surge is off the deck before the rider has walked its foothold back.
    const world = playing({ hits: 3, recover, pace: 2 });
    const rider = world.riders[0]!;
    rider.hits = 1;
    rider.x = footholdX(1, 3);
    for (let i = 0; i < T.STREAK_FOR_STEP; i++) {
      assert.equal(rider.hits, 1);
      surge(world, HIGH, -200);
      until(world, (w) => w.surges.length === 0, 2000, DUCK, DUCK);
    }
    assert.equal(rider.hits, recover ? 0 : 1);
    assert.equal(rider.streak, recover ? 0 : T.STREAK_FOR_STEP);
    if (!recover) continue;
    // It walks forward to the foothold it won, free to jump on the way.
    assert.ok(rider.x > footholdX(1, 3) && rider.x < T.START_X);
    until(world, (w) => w.riders[0]!.x === T.START_X, 2000);
    assert.equal(rider.x, T.START_X);
    // At the front there is nothing to win: the streak just stays full.
    for (let i = 0; i < T.STREAK_FOR_STEP + 1; i++) {
      surge(world, HIGH, 60);
      until(world, (w) => w.surges.length === 0, 2000, DUCK, DUCK);
    }
    assert.equal(rider.streak, T.STREAK_FOR_STEP);
    assert.equal(rider.hits, 0);
  }
});

test("a flipping surge changes height at the gate, before it reaches anyone", () => {
  const world = playing();
  const flipping = surge(world, LOW, 0, { x: T.SPAWN_X, flip: true });
  until(world, () => flipping.x <= T.GATE_X, 2000);
  assert.equal(flipping.kind, HIGH);
  assert.equal(flipping.flip, false);
  assert.ok(flipping.x > T.START_X + T.REACH);
  assert.equal(toView(world).surges[0]!.flips, false);
});

test("the view is the world in pixels, and a clone shares nothing with it", () => {
  const world = playing({ hits: 4 });
  surge(world, HIGH, 100, { flip: false });
  steps(world, 10, JUMP, DUCK);
  const view = toView(world);
  assert.equal(view.riders[0]!.x, 600);
  assert.ok(view.riders[0]!.air && view.riders[0]!.y > 0);
  assert.ok(view.riders[1]!.duck && !view.riders[1]!.air);
  assert.equal(view.riders[1]!.foothold, 600);
  assert.equal(view.maxHits, 4);
  assert.equal(view.streakFor, T.STREAK_FOR_STEP);
  assert.equal(view.surges[0]!.kind, HIGH);
  assert.equal(view.limit, T.DEFAULT_SECONDS * T.STEPS_PER_SECOND);
  assert.equal(T.DEFAULT_SECONDS, 120);
  const copy = cloneWorld(world);
  steps(copy, 30, JUMP, JUMP);
  assert.notDeepEqual(copy, world);
  assert.deepEqual(
    toView(world),
    view,
    "stepping the clone left the world alone",
  );
});
