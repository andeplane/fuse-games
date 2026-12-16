import test from "node:test";
import assert from "node:assert/strict";
import {
  COLLIDERS,
  QUEEN_LETHAL,
  WEAPONS,
  FLY_TERMINAL,
  S,
  type UnitView,
} from "../src/engine/index.js";
import {
  bodyShape,
  JUMP_SECONDS,
  JUMP_SHAPE,
  LAND_HEIGHT,
  LAND_SECONDS,
  landings,
} from "../src/render/flight-trace.js";
import {
  flashBeatSteps,
  STUN_BEAT_STEPS,
  flashing,
  unitPose,
  type PoseContext,
} from "../src/render/animation.js";
import { dashLift, diveReach, swordOf } from "../src/render/action-pose.js";
import { openingView, RULES, unitView, withUnit } from "./render-kit.js";
import { art, still, frameOf } from "./render-animation-kit.js";

test("a landing is read from two views, harder the faster the fall", () => {
  const base = openingView();
  const air = withUnit(base, 0, { grounded: false, y: 100 });
  const ground = (y: number, step = 1) =>
    withUnit({ ...base, step: base.step + step }, 0, { grounded: true, y });
  const soft = landings(air, ground(100.4));
  assert.equal(soft.length, 1);
  assert.equal(soft[0]?.slot, 0);
  assert.ok((soft[0]?.strength ?? 0) > 0 && (soft[0]?.strength ?? 0) < 0.5);
  assert.equal(landings(air, ground(100 + FLY_TERMINAL / S))[0]?.strength, 1);
  assert.equal(landings(air, ground(106))[0]?.strength, 1, "never past 1");
  assert.equal(
    landings(air, ground(100 + FLY_TERMINAL / S, 2))[0]?.strength,
    0.5,
    "the fall is per step",
  );
  assert.deepEqual(landings(air, ground(99)), [], "rose onto it");
  assert.deepEqual(landings(air, ground(200)), [], "a respawn, not a fall");
  assert.deepEqual(landings(air, air), [], "still in the air");
  assert.deepEqual(landings(ground(100), ground(101)), [], "was standing");
  assert.deepEqual(landings(air, ground(101, 0)), [], "the same step again");
  assert.deepEqual(landings(air, withUnit(ground(101), 0, { dead: true })), []);
  assert.deepEqual(landings(withUnit(air, 0, { dead: true }), ground(101)), []);
  assert.deepEqual(landings({ ...air, units: [] }, ground(101)), []);
});

test("a body squashes on landing and a Worker stretches on its jump, then both ease back", () => {
  const whole = { w: 1, h: 1 };
  for (const kind of ["worker", "warrior", "queen"] as const) {
    const hit = bodyShape(kind, 0, 1, -1);
    assert.equal(hit.h, LAND_HEIGHT[kind]);
    assert.ok(hit.w > 1, "wider as it is shorter");
    const half = bodyShape(kind, LAND_SECONDS / 2, 1, -1);
    assert.ok(half.h > hit.h && half.h < 1);
    assert.ok(bodyShape(kind, 0, 0.5, -1).h > hit.h, "a soft landing less");
    assert.equal(bodyShape(kind, 0, 7, -1).h, hit.h);
    assert.deepEqual(bodyShape(kind, 0, -1, -1), whole);
    assert.deepEqual(bodyShape(kind, LAND_SECONDS, 1, -1), whole);
    assert.deepEqual(bodyShape(kind, -1, 1, -1), whole, "never landed");
  }
  assert.deepEqual(bodyShape("worker", -1, 0, 0), JUMP_SHAPE);
  const rising = bodyShape("worker", -1, 0, JUMP_SECONDS / 2);
  assert.ok(rising.w > JUMP_SHAPE.w && rising.w < 1);
  assert.ok(rising.h < JUMP_SHAPE.h && rising.h > 1);
  assert.deepEqual(bodyShape("worker", -1, 0, JUMP_SECONDS), whole);
  assert.deepEqual(bodyShape("queen", -1, 0, 0), whole, "only a Worker jumps");
  assert.equal(
    bodyShape("worker", 0, 1, 0).h,
    LAND_HEIGHT.worker,
    "a landing wins over the jump before it",
  );
});

test("a fighter lunges while its dash carries it or its sword can kill", () => {
  for (const kind of ["warrior", "queen"] as const) {
    const sheet = `${kind}-cyan`;
    const lunge = frameOf(sheet, "attack");
    const pose = (patch: Parameters<typeof unitView>[0]): number =>
      unitPose(art, unitView({ kind, grounded: false, ...patch }), still).frame;
    assert.equal(
      pose({ dashing: true, attacking: true, attackStep: 3 }),
      lunge,
    );
    assert.equal(pose({ dashing: true, attackStep: 3 }), lunge, "carried");
    assert.equal(pose({ attacking: true, attackStep: 3 }), lunge, "lethal");
    assert.equal(
      pose({ dashing: true, attacking: true, grounded: true, moving: true }),
      lunge,
      "along the ground too",
    );
    assert.notEqual(
      pose({ attackStep: 30 }),
      lunge,
      "cooling down: the sword is back in",
    );
  }
  assert.equal(
    unitPose(
      art,
      unitView({
        kind: "queen",
        grounded: false,
        diving: true,
        attacking: true,
      }),
      still,
    ).frame,
    frameOf("queen-cyan", "dive"),
    "a dive kills in its own pose",
  );
  assert.equal(
    unitPose(
      art,
      unitView({ kind: "warrior", speed: true, dashing: true, attackStep: 2 }),
      still,
    ).frame,
    frameOf("speed-warrior-cyan", "attack"),
  );
});

test("a stunned unit blinks fast and hangs limp in the air; a Worker in a hive hole sits still", () => {
  const stunned = unitView({ kind: "warrior", stunned: true, stun: 20 });
  assert.equal(flashing(stunned, 0, RULES), true);
  assert.equal(flashing(stunned, STUN_BEAT_STEPS, RULES), false);
  assert.equal(flashing(stunned, STUN_BEAT_STEPS * 2, RULES), true);
  assert.ok(
    STUN_BEAT_STEPS < flashBeatSteps(RULES),
    "quicker than invulnerability",
  );
  assert.equal(
    flashing({ ...stunned, invulnerable: true }, STUN_BEAT_STEPS, RULES),
    false,
    "the stun's beat wins",
  );
  assert.equal(unitPose(art, stunned, still).sheet, "warrior-flash");
  const beating: PoseContext = { ...still, sinceFlap: 0, dy: -2 };
  assert.equal(
    unitPose(art, { ...stunned, grounded: false }, beating).frame,
    frameOf("warrior-cyan", "glide"),
    "no wing beat while stunned",
  );
  assert.equal(
    unitPose(art, { ...stunned, grounded: true }, still).frame,
    frameOf("warrior-cyan", "idle"),
  );
  const sitting = unitView({ depositing: true, grounded: false, moving: true });
  assert.equal(
    unitPose(art, sitting, { ...still, dy: 3 }).frame,
    frameOf("worker-cyan", "idle"),
  );
});

test("a dashing unit is raised until its pose sits on its lifted box", () => {
  const warrior = unitView({ kind: "warrior", dashing: true });
  const queen = unitView({ kind: "queen", dashing: true });
  const lift = (unit: UnitView, gap: number) => dashLift(unit, gap, RULES);
  assert.equal(lift(warrior, 0), COLLIDERS.warriorDash.lift / S);
  assert.ok(lift(warrior, 0) > 3 && lift(warrior, 0) < 3.5);
  assert.equal(lift(queen, 6), COLLIDERS.queenDash.lift / S - 6);
  assert.equal(lift(queen, 20), 0, "a pose painted higher is not lowered");
  assert.equal(lift({ ...warrior, dashing: false }, 0), 0);
  assert.equal(lift(unitView({ dashing: true }), 0), 0, "a Worker never");
});

test("a diving blade is drawn on to the engine's tip when the art's is short", () => {
  const tip = Math.max(...WEAPONS.queenDive.map((box) => box.y + box.hh)) / S;
  assert.ok(
    tip > 10 && tip < 11,
    `the engine's tip is ${tip} px under the feet`,
  );
  assert.equal(RULES.diveTip, tip);
  assert.equal(diveReach(4, RULES), Math.round(tip - 4));
  assert.equal(
    diveReach(Math.round(tip) - 1, RULES),
    0,
    "a pixel short is close enough",
  );
  assert.equal(diveReach(Math.round(tip), RULES), 0);
  assert.equal(diveReach(40, RULES), 0, "never shortened");
});

test("a sword is ready, lethal or cooling down", () => {
  assert.equal(swordOf(unitView()), "none", "a Worker has none");
  assert.equal(swordOf(unitView({ kind: "queen", dead: true })), "none");
  assert.equal(swordOf(unitView({ kind: "warrior" })), "ready");
  assert.equal(
    swordOf(unitView({ kind: "warrior", attacking: true, attackStep: 4 })),
    "lethal",
  );
  assert.equal(
    swordOf(unitView({ kind: "queen", attackStep: QUEEN_LETHAL + 1 })),
    "cooling",
  );
});
