import test from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/engine/tuning.js";
import { NEUTRAL } from "../src/engine/index.js";
import { moveUnit } from "../src/engine/motion.js";
import { type Unit } from "../src/engine/types.js";
import { control } from "./engine-kit.js";
import {
  FLOOR,
  FLAT,
  unit,
  fly,
  LEFT,
  RIGHT,
  PRESS,
  HIGH,
  airborne,
  DEEP,
} from "./engine-motion-kit.js";

/** Pixels climbed (negative: fallen) after `seconds` of pressing every `period` steps. */
function climb(
  { period, seconds }: { period: number; seconds: number },
  patch: Partial<Unit> = {},
): number {
  const flyer = airborne(patch);
  fly(flyer, seconds * 60, (i) => (i % period === 0 ? PRESS : NEUTRAL), DEEP);
  return (HIGH * tuning.S - flyer.y) / tuning.S;
}

test("a Warrior walks at 5.6 u/s, flies at 6 u/s and glides on when it lets go", () => {
  const warrior = unit("warrior", [100, FLOOR], { ground: 0 });
  fly(warrior, 90, () => RIGHT);
  assert.equal(warrior.vx, tuning.WING_WALK_SPEED);
  moveUnit(warrior, NEUTRAL, FLAT);
  assert.equal(
    warrior.vx,
    tuning.WING_WALK_SPEED - Math.trunc((tuning.WING_WALK_SPEED * 4) / 15),
  );
  fly(warrior, 20, () => NEUTRAL);
  assert.equal(warrior.vx, 0);
  assert.equal(warrior.ground, 0);
  const flyer = airborne();
  fly(flyer, 40, () => RIGHT, DEEP);
  assert.equal(flyer.vx, tuning.FLY_SPEED);
  assert.ok(Math.abs((tuning.FLY_SPEED * 60) / tuning.S - 66) < 0.1);
  // In the air it glides: 40 steps later it still has a quarter of its speed.
  fly(flyer, 40, () => NEUTRAL, DEEP);
  assert.ok(flyer.vx > tuning.FLY_SPEED / 5 && flyer.vx < tuning.FLY_SPEED / 3);
  const fast = airborne({ speed: true });
  fly(fast, 40, () => LEFT, DEEP);
  assert.equal(fast.vx, -tuning.speedy(tuning.FLY_SPEED, true));
});

test("a flap is a push, not a jump: thrust for 0.3 s that about balances gravity", () => {
  assert.equal(tuning.FLAP_STEPS, 18);
  assert.equal(tuning.FLAP_IMPULSE, tuning.FLAP_THRUST * tuning.FLAP_STEPS);
  const flyer = airborne();
  moveUnit(flyer, PRESS, DEEP);
  assert.equal(flyer.flapped, true);
  assert.equal(flyer.vy, tuning.FLY_GRAVITY - tuning.FLAP_THRUST);
  moveUnit(flyer, NEUTRAL, DEEP);
  assert.equal(flyer.flapped, false);
  assert.equal(flyer.vy, 2 * (tuning.FLY_GRAVITY - tuning.FLAP_THRUST));
  fly(flyer, tuning.FLAP_STEPS - 2, () => NEUTRAL, DEEP);
  assert.equal(
    flyer.vy,
    tuning.FLAP_STEPS * (tuning.FLY_GRAVITY - tuning.FLAP_THRUST),
  );
  assert.deepEqual(flyer.flaps, [0, 0, 0, 0, 0]);
  // The push is over: gravity alone.
  moveUnit(flyer, NEUTRAL, DEEP);
  assert.equal(
    flyer.vy,
    tuning.FLAP_STEPS * (tuning.FLY_GRAVITY - tuning.FLAP_THRUST) +
      tuning.FLY_GRAVITY,
  );
});

test("one press from a hover rises about 6 px", () => {
  const flyer = airborne();
  let top = flyer.y;
  fly(
    flyer,
    60,
    (i) => {
      top = Math.min(top, flyer.y);
      return i === 0 ? PRESS : NEUTRAL;
    },
    DEEP,
  );
  const rise = (HIGH * tuning.S - top) / tuning.S;
  assert.ok(rise > 5 && rise < 7, `rose ${rise} px`);
});

test("holding the button does nothing", () => {
  const held = airborne(),
    idle = airborne();
  fly(held, 60, () => control({ held: true }), DEEP);
  fly(idle, 60, () => NEUTRAL, DEEP);
  assert.equal(held.y, idle.y);
  assert.equal(held.vy, tuning.FLY_TERMINAL);
  assert.equal(held.flapped, false);
});

test("flaps overlap and add up, five at most, and the climb is capped at 10 u/s", () => {
  const flyer = airborne();
  moveUnit(flyer, PRESS, DEEP);
  moveUnit(flyer, PRESS, DEEP);
  assert.equal(flyer.vy, 2 * tuning.FLY_GRAVITY - 3 * tuning.FLAP_THRUST);
  fly(flyer, tuning.MAX_FLAPS - 2, () => PRESS, DEEP);
  assert.equal(flyer.flaps.filter((left) => left > 0).length, tuning.MAX_FLAPS);
  // A sixth press while five run is lost.
  moveUnit(flyer, PRESS, DEEP);
  assert.equal(flyer.flapped, false);
  fly(flyer, 8, () => NEUTRAL, DEEP);
  assert.equal(flyer.vy, -tuning.FLY_MAX_RISE);
  assert.ok(Math.abs((tuning.FLY_MAX_RISE * 60) / tuning.UNIT - 10) < 0.01);
  // A speed gate lets a Warrior climb 1.15 times as fast; a Queen never has one.
  const fast = airborne({ speed: true });
  fly(fast, 14, () => PRESS, DEEP);
  assert.equal(fast.vy, -Math.trunc((tuning.FLY_MAX_RISE * 23) / 20));
});

test("a fall is capped, one flap only slows it, two overlapping ones turn it into a climb within 0.17 s", () => {
  const one = airborne();
  fly(one, 40, () => NEUTRAL, DEEP);
  assert.equal(one.vy, tuning.FLY_TERMINAL);
  fly(one, tuning.FLAP_STEPS, (i) => (i === 0 ? PRESS : NEUTRAL), DEEP);
  assert.ok(one.vy > 0 && one.vy < tuning.FLY_TERMINAL);
  const two = airborne({ vy: tuning.FLY_TERMINAL });
  let steps = 0;
  while (two.vy >= 0 && steps < 60) {
    moveUnit(two, steps < 2 ? PRESS : NEUTRAL, DEEP);
    steps += 1;
  }
  assert.ok(steps <= 10, `rising after ${steps} steps`);
});

test("press rate against height over five seconds: 2 a second sinks, about 2.8 holds, 3 and more climb", () => {
  // Presses a second -> pixels gained in 5 s. docs/engine.md quotes these.
  const table = {
    2: climb({ period: 30, seconds: 5 }),
    2.73: climb({ period: 22, seconds: 5 }),
    2.86: climb({ period: 21, seconds: 5 }),
    3: climb({ period: 20, seconds: 5 }),
    4: climb({ period: 15, seconds: 5 }),
    6: climb({ period: 10, seconds: 5 }),
  };
  const sinkThreshold = -400;
  assert.ok(table[2] < sinkThreshold, `2 Hz ${table[2]}`);
  // The balance point lies between 22 and 21 steps a press; 21.7 is the exact figure.
  assert.ok(Math.abs(table[2.73]) < 20, `2.73 Hz ${table[2.73]}`);
  assert.ok(table[2.86] > 100, `2.86 Hz ${table[2.86]}`);
  assert.ok(table[3] > 380 && table[3] < 470, `3 Hz ${table[3]}`);
  assert.ok(table[4] > 500, `4 Hz ${table[4]}`);
  // Mashing gains little over four a second: the climb is capped at 110 px/s.
  assert.ok(table[6] >= table[4] && table[6] <= 550, `6 Hz ${table[6]}`);
  assert.equal(tuning.HOVER_HZ, 3);
});

test("after a take-off gravity is weaker until the next landing: fewer presses hold a height", () => {
  assert.ok(climb({ period: 30, seconds: 5 }, { light: true }) > 0);
  assert.ok(climb({ period: 30, seconds: 5 }) < 0);
  assert.ok(climb({ period: 40, seconds: 5 }, { light: true }) < 0);
  const flyer = airborne({ light: true });
  moveUnit(flyer, NEUTRAL, DEEP);
  assert.equal(flyer.vy, tuning.FLY_GRAVITY_LIGHT);
});
