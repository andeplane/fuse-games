import test from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/engine/tuning.js";
import { COLLIDERS } from "../src/engine/shapes.js";
import { NEUTRAL } from "../src/engine/index.js";
import { moveUnit } from "../src/engine/motion.js";
import { control } from "./engine-kit.js";
import {
  FLOOR,
  FLAT,
  unit,
  fly,
  PRESS,
  airborne,
  DEEP,
} from "./engine-motion-kit.js";

test("a press on the ground is a take-off, not a flap: a short strong push that ends running flaps", () => {
  const warrior = unit("warrior", [100, FLOOR], { ground: 0 });
  warrior.flaps[0] = 7;
  moveUnit(warrior, PRESS, FLAT);
  assert.equal(warrior.flapped, true);
  assert.equal(warrior.light, true);
  assert.deepEqual(warrior.flaps, [0, 0, 0, 0, 0]);
  assert.equal(warrior.ground, -1);
  assert.equal(warrior.vy, tuning.FLY_GRAVITY_LIGHT - tuning.TAKEOFF_THRUST);
  fly(warrior, tuning.TAKEOFF_STEPS - 1, () => NEUTRAL);
  const launch =
    tuning.TAKEOFF_STEPS * (tuning.TAKEOFF_THRUST - tuning.FLY_GRAVITY_LIGHT);
  assert.equal(warrior.vy, -launch);
  // About 85 px/s.
  assert.ok(Math.abs((launch * 60) / tuning.S - 85) < 1);
  let top = warrior.y;
  fly(warrior, 120, () => {
    top = Math.min(top, warrior.y);
    return NEUTRAL;
  });
  const rise = (FLOOR * tuning.S - top) / tuning.S;
  assert.ok(rise > 9 && rise < 13, `take-off alone rises ${rise} px`);
  // Landed: normal gravity again, nothing left running.
  assert.equal(warrior.ground, 0);
  assert.equal(warrior.light, false);
  assert.equal(warrior.takeoff, 0);
});

test("the top of the screen is a ceiling: a Queen stops at it, a Warrior bounces off at 4 u/s at most", () => {
  const queen = unit("queen", [100, 60]);
  fly(queen, 120, (i) => (i % 6 === 0 ? PRESS : NEUTRAL));
  assert.equal(queen.y, COLLIDERS.queenFly.height);
  assert.equal(queen.vy, 0);
  fly(queen, 60, (i) => (i % 6 === 0 ? PRESS : NEUTRAL));
  assert.equal(queen.y, COLLIDERS.queenFly.height);
  const warrior = unit("warrior", [100, 20], { vy: -tuning.FLY_MAX_RISE });
  warrior.flaps.fill(tuning.FLAP_STEPS);
  let bounced = 0;
  for (let i = 0; i < 20 && bounced === 0; i += 1) {
    moveUnit(warrior, NEUTRAL, FLAT);
    if (warrior.y === tuning.WARRIOR_HEIGHT) bounced = warrior.vy;
  }
  assert.equal(bounced, tuning.CEILING_BOUNCE_MAX);
  // A slow touch keeps 0.6 of its speed.
  const slow = unit("warrior", [100, 16], { vy: -1000 - tuning.FLY_GRAVITY });
  slow.y = tuning.WARRIOR_HEIGHT + 100;
  moveUnit(slow, NEUTRAL, FLAT);
  assert.equal(slow.y, tuning.WARRIOR_HEIGHT);
  assert.equal(slow.vy, 600);
});

test("a stunned unit cannot steer, flap, jump or turn, and drifts at 10 u/s at most", () => {
  const flyer = airborne({ stun: 3, vx: 3 * tuning.STUN_SPEED, facing: 1 });
  fly(flyer, 3, () => control({ left: true, pressed: true, held: true }), DEEP);
  assert.equal(flyer.flapped, false);
  assert.equal(flyer.vy, 3 * tuning.FLY_GRAVITY);
  assert.equal(flyer.stun, 0);
  assert.equal(flyer.facing, 1);
  assert.ok(flyer.vx > 0 && flyer.vx < tuning.STUN_SPEED);
  assert.ok(flyer.vx > tuning.STUN_SPEED - Math.trunc(tuning.STUN_SPEED / 10));
  // The press was remembered and fires when the stun ends.
  moveUnit(flyer, NEUTRAL, DEEP);
  assert.equal(flyer.flapped, true);
  const grounded = unit("warrior", [100, FLOOR], { ground: 0, stun: 5 });
  moveUnit(grounded, PRESS, FLAT);
  assert.equal(grounded.ground, 0);
  const worker = unit("worker", [100, FLOOR], {
    ground: 0,
    stun: 2,
    vx: -3 * tuning.STUN_SPEED,
    regular: true,
  });
  moveUnit(worker, control({ right: true, pressed: true, held: true }), FLAT);
  assert.equal(worker.jumping, false);
  assert.equal(
    worker.vx,
    -tuning.STUN_SPEED + Math.trunc(tuning.STUN_SPEED / 60),
  );
  moveUnit(worker, NEUTRAL, FLAT);
  assert.equal(worker.stun, 0);
  assert.equal(worker.regular, false);
});

const HELD = control({ held: true });

test("a press up to three steps early still fires: a Worker's jump just before it lands, a flap at the end of a stun", () => {
  // Steps from a press in the air to the landing, by how far above the floor the fall starts.
  const landsAfter = (height: number): number => {
    const probe = unit("worker", [100, FLOOR - height]);
    let steps = 0;
    while (probe.ground < 0) {
      moveUnit(probe, NEUTRAL, FLAT);
      steps += 1;
    }
    return steps;
  };
  const jumped = (lead: number): boolean => {
    const height = 20;
    const worker = unit("worker", [100, FLOOR - height]);
    const total = landsAfter(height);
    // The press comes `lead` steps before the first step on which the Worker stands on the floor.
    for (let i = 0; i < total + 1; i += 1)
      moveUnit(worker, i === total - lead ? PRESS : HELD, FLAT);
    return worker.vy < 0 && worker.jumping;
  };
  assert.equal(jumped(0), true);
  assert.equal(jumped(tuning.PRESS_BUFFER), true);
  assert.equal(jumped(tuning.PRESS_BUFFER + 1), false);

  const warrior = unit("warrior", [100, 150], { stun: tuning.PRESS_BUFFER });
  moveUnit(warrior, PRESS, FLAT);
  assert.equal(warrior.buffer, tuning.PRESS_BUFFER);
  assert.ok(warrior.flaps.every((left) => left === 0));
  fly(warrior, tuning.PRESS_BUFFER - 1, () => NEUTRAL);
  assert.ok(warrior.flaps.every((left) => left === 0));
  moveUnit(warrior, NEUTRAL, FLAT);
  assert.equal(warrior.flaps.filter((left) => left > 0).length, 1);
  assert.equal(warrior.buffer, 0);
  // Pressed too early, it is forgotten.
  const early = unit("warrior", [100, 150], { stun: tuning.PRESS_BUFFER + 2 });
  moveUnit(early, PRESS, FLAT);
  fly(early, tuning.PRESS_BUFFER + 4, () => NEUTRAL);
  assert.ok(early.flaps.every((left) => left === 0));
  assert.equal(early.buffer, 0);
});

test("a press every 8 steps (the page's hold-to-flap) stacks three flaps and climbs; down held from the ground starts no dive", () => {
  const warrior = unit("warrior", [100, 200]);
  let most = 0;
  fly(warrior, 120, (i) => {
    most = Math.max(most, warrior.flaps.filter((left) => left > 0).length);
    return i % 8 === 0 ? PRESS : HELD;
  });
  assert.equal(most, 3);
  assert.ok(warrior.y < 150 * tuning.S);
  const queen = unit("queen", [100, FLOOR], { ground: 0 });
  fly(queen, 30, (i) =>
    control({ down: true, pressed: i === 5 || i === 15, held: true }),
  );
  assert.equal(queen.diving, false);
  assert.ok(queen.y < FLOOR * tuning.S);
});
