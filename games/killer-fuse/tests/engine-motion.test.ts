import test from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/engine/tuning.js";
import { NEUTRAL, WIDTH } from "../src/engine/index.js";
import { moveUnit, dirOf, steer } from "../src/engine/motion.js";
import { type Unit } from "../src/engine/types.js";
import { control } from "./engine-kit.js";
import {
  FLOOR,
  rect,
  arena,
  FLAT,
  unit,
  fly,
  LEFT,
  RIGHT,
} from "./engine-motion-kit.js";

test("a Worker falls onto the floor and stands on it", () => {
  const worker = unit("worker", [100, 200]);
  moveUnit(worker, NEUTRAL, FLAT);
  assert.equal(worker.vy, tuning.WORKER_GRAVITY);
  fly(worker, 60, () => NEUTRAL);
  assert.equal(worker.ground, 0);
  assert.equal(worker.y, FLOOR * tuning.S);
  assert.equal(worker.vy, 0);
  // A long fall is capped at 11.3 u/s.
  const high = unit("worker", [100, -2000]);
  fly(high, 60, () => NEUTRAL, arena(rect({ x: 0, y: 9000, w: 480, h: 10 })));
  assert.equal(high.vy, tuning.WORKER_TERMINAL);
});

test("a Worker runs at 7 u/s, turns to face its direction and stops dead when the stick is released", () => {
  const worker = unit("worker", [100, FLOOR], { ground: 0 });
  fly(worker, 20, () => RIGHT);
  assert.equal(worker.vx, tuning.RUN_SPEED);
  assert.equal(worker.facing, 1);
  const from = worker.x;
  fly(worker, 60, () => RIGHT);
  // 7 units of 11 px in a second.
  assert.ok(Math.abs(worker.x - from - 77 * tuning.S) < tuning.S);
  fly(worker, 10, () => LEFT);
  assert.equal(worker.facing, -1);
  moveUnit(worker, NEUTRAL, FLAT);
  assert.equal(worker.vx, 0);
  assert.equal(dirOf(control({ left: true, right: true })), 0);
});

test("the screen wraps horizontally in both directions", () => {
  const worker = unit("worker", [2, FLOOR], { ground: 0 });
  fly(worker, 30, () => LEFT);
  assert.ok(worker.x > WIDTH - 40 * tuning.S && worker.x < WIDTH);
  fly(worker, 60, () => RIGHT);
  assert.ok(worker.x < 50 * tuning.S);
});

/** The peak of a jump in units, its apex step and its steps in the air, with the button let go after `hold` steps. */
function jumpOf(hold: number): { peak: number; apex: number; air: number } {
  const worker = unit("worker", [100, FLOOR], { ground: 0 });
  let top = worker.y,
    apex = 0,
    air = 0;
  for (let i = 0; i < 120; i += 1) {
    moveUnit(worker, control({ pressed: i === 0, held: i < hold }), FLAT);
    if (worker.y < top) {
      top = worker.y;
      apex = i + 1;
    }
    if (worker.ground < 0) air = i + 1;
  }
  return { peak: (FLOOR * tuning.S - top) / tuning.UNIT, apex, air };
}

test("a Worker's jump height follows how long the button is held", () => {
  // Release step -> peak in units; each within 6 % of the chosen figure.
  const wanted: readonly (readonly [number, number])[] = [
    [1, 0.86],
    [3, 1.32],
    [4, 2.11],
    [8, 3.05],
    [12, 3.46],
    [200, 3.83],
  ];
  for (const [hold, peak] of wanted) {
    const got = jumpOf(hold).peak;
    assert.ok(
      Math.abs(got - peak) <= peak * 0.06,
      `released on step ${hold}: ${got.toFixed(3)} u, wanted ${peak}`,
    );
  }
  // Longer holds never jump lower.
  let last = 0;
  for (let hold = 1; hold <= 45; hold += 1) {
    const { peak } = jumpOf(hold);
    assert.ok(peak >= last, `hold ${hold}`);
    last = peak;
  }
  // A full jump tops out about 0.38 s in and lasts about 0.8 s.
  const full = jumpOf(200);
  assert.ok(full.apex >= 21 && full.apex <= 25, `apex step ${full.apex}`);
  assert.ok(full.air >= 45 && full.air <= 51, `air ${full.air} steps`);
});

test("a jump launches at 14 u/s, and there is no jump in the air", () => {
  const worker = unit("worker", [100, FLOOR], { ground: 0 });
  moveUnit(worker, control({ pressed: true, held: true }), FLAT);
  // The hold push keeps the launch speed against gravity.
  assert.equal(worker.vy, -tuning.JUMP_SPEED);
  assert.equal(worker.flapped, true);
  assert.equal(worker.jumping, true);
  assert.equal(worker.jumpStep, 2);
  moveUnit(worker, NEUTRAL, FLAT);
  assert.equal(worker.jumping, false);
  assert.ok(worker.vy > -tuning.JUMP_SPEED);
  const before = worker.vy;
  moveUnit(worker, control({ pressed: true, held: true }), FLAT);
  assert.equal(worker.vy, before + tuning.WORKER_GRAVITY);
  assert.equal(worker.flapped, false);
  // Let go in the later part of the hold: the push fades over two steps.
  const late = unit("worker", [100, FLOOR], { ground: 0 });
  fly(late, 6, (i) => control({ pressed: i === 0, held: true }));
  moveUnit(late, NEUTRAL, FLAT);
  assert.equal(late.jumpStep, -1);
  moveUnit(late, NEUTRAL, FLAT);
  assert.equal(late.jumpStep, 0);
});

test("a Worker may still jump for three steps after walking off a ledge, and falls more softly", () => {
  const ledge = arena(rect({ x: 0, y: 200, w: 100, h: 6 }));
  const walkOff = (): Unit => {
    const worker = unit(
      "worker",
      [100 + tuning.WORKER_HALF / tuning.S - 1, 200],
      {
        ground: 1,
        vx: tuning.RUN_SPEED,
      },
    );
    let steps = 0;
    while (worker.ground >= 0 && steps < 30) {
      moveUnit(worker, RIGHT, ledge);
      steps += 1;
    }
    assert.equal(worker.ground, -1);
    assert.equal(worker.coyote, tuning.COYOTE_STEPS);
    assert.equal(worker.light, true);
    return worker;
  };
  assert.equal(tuning.COYOTE_STEPS, 3);
  const quick = walkOff();
  const falling = quick.vy;
  moveUnit(quick, RIGHT, ledge);
  assert.equal(quick.vy, falling + tuning.WORKER_GRAVITY_LEDGE);
  moveUnit(quick, control({ right: true, pressed: true, held: true }), ledge);
  assert.ok(quick.vy < 0);
  assert.equal(quick.coyote, 0);
  assert.equal(quick.light, false);
  const late = walkOff();
  for (let i = 0; i < tuning.COYOTE_STEPS; i += 1) moveUnit(late, RIGHT, ledge);
  moveUnit(late, control({ right: true, pressed: true, held: true }), ledge);
  assert.ok(late.vy > 0);
});

test("a speed Worker runs 1.3 times as fast", () => {
  const worker = unit("worker", [100, FLOOR], { ground: 0, speed: true });
  fly(worker, 20, () => RIGHT);
  assert.equal(worker.vx, tuning.speedy(tuning.RUN_SPEED, true));
  assert.equal(tuning.speedy(2000, true), 2600);
  assert.equal(tuning.speedy(2000, false), 2000);
});

test("a Worker keeps little of its speed in the air once the stick is released", () => {
  const worker = unit("worker", [100, 100], { vx: tuning.RUN_SPEED });
  moveUnit(worker, NEUTRAL, FLAT);
  assert.equal(
    worker.vx,
    tuning.RUN_SPEED - Math.trunc((tuning.RUN_SPEED * 6) / 35),
  );
  fly(worker, 30, () => NEUTRAL);
  assert.equal(worker.vx, 0);
});

test("steering: speed builds to the top, drag works only when not pushing along the motion", () => {
  const drag = [1, 10] as const;
  // Pushing along the motion: no drag, capped at the top.
  assert.equal(steer(100, 1, 50, 1000, drag), 150);
  assert.equal(steer(980, 1, 50, 1000, drag), 1000);
  assert.equal(steer(-980, -1, 50, 1000, drag), -1000);
  // Turning: drag and the push both work against the motion.
  assert.equal(steer(1000, -1, 50, 1000, drag), 850);
  // Faster than the top after a bounce: drag brings it back, the stick adds nothing.
  assert.equal(steer(2000, 1, 50, 1000, drag), 1800);
  // Coasting: drag, then rest.
  assert.equal(steer(1000, 0, 50, 1000, drag), 900);
  assert.equal(steer(-1000, 0, 50, 1000, drag), -900);
  assert.equal(steer(30, 0, 50, 1000, drag), 0);
});
