import test from "node:test";
import assert from "node:assert/strict";
import * as tuning from "../src/engine/tuning.js";
import {
  COLLIDERS,
  colliderOf,
  hitBoxesOf,
  lethal,
  weaponOf,
  HIT_BOXES,
  WEAPONS,
} from "../src/engine/shapes.js";
import { NEUTRAL } from "../src/engine/index.js";
import { moveUnit, endDash, fits, sheathe } from "../src/engine/motion.js";
import { type Unit } from "../src/engine/types.js";
import { control } from "./engine-kit.js";
import {
  FLOOR,
  rect,
  arena,
  FLAT,
  unit,
  fly,
  RIGHT,
  PRESS,
  HIGH,
  airborne,
  DEEP,
} from "./engine-motion-kit.js";

// --- The sword ------------------------------------------------------------------------------------------------------

const ATTACK = control({ attack: true });

/** The steps (1 on the press) on which the unit's weapon is lethal, and the step on which a held-down press starts the next attack. */
function swing(kind: "warrior" | "queen"): { lethal: number[]; next: number } {
  const fighter = unit(kind, [100, HIGH]);
  const steps: number[] = [];
  let next = 0;
  for (let step = 1; step <= 60 && next === 0; step += 1) {
    // Pressing on every step: only the first press and the first one after the period take.
    moveUnit(fighter, ATTACK, DEEP);
    if (step > 1 && fighter.attack === 1) next = step;
    else if (lethal(fighter)) steps.push(step);
  }
  return { lethal: steps, next };
}

const firstSteps = (length: number): number[] =>
  Array.from({ length }, (_, i) => i + 1);

test("a Warrior's sword is lethal on steps 1 to 19 and its next attack starts on step 45", () => {
  assert.deepEqual([tuning.WARRIOR_LETHAL, tuning.WARRIOR_PERIOD], [19, 44]);
  const { lethal: steps, next } = swing("warrior");
  assert.deepEqual(steps, firstSteps(19));
  assert.equal(next, 45);
});

test("a Queen's dash is lethal on steps 1 to 17 and her next attack starts on step 37", () => {
  assert.deepEqual([tuning.QUEEN_LETHAL, tuning.QUEEN_PERIOD], [17, 36]);
  const { lethal: steps, next } = swing("queen");
  assert.deepEqual(steps, firstSteps(17));
  assert.equal(next, 37);
});

test("a Worker has no attack", () => {
  const worker = unit("worker", [100, FLOOR], { ground: 0 });
  fly(worker, 5, () => ATTACK);
  assert.equal(worker.attack, 0);
  assert.equal(worker.dashing, false);
  assert.equal(worker.attackBuffer, 0);
});

test("an attack press is remembered six steps: it fires when the cooldown ends, and is lost when it came earlier", () => {
  assert.equal(tuning.ATTACK_BUFFER, 6);
  const startsAgain = (lead: number): boolean => {
    const warrior = unit("warrior", [100, HIGH]);
    // Step 45 is the first on which a new attack may start; the second press comes `lead` steps before it.
    for (let step = 1; step <= 45; step += 1)
      moveUnit(
        warrior,
        step === 1 || step === 45 - lead ? ATTACK : NEUTRAL,
        DEEP,
      );
    return warrior.attack === 1;
  };
  assert.equal(startsAgain(0), true);
  assert.equal(startsAgain(tuning.ATTACK_BUFFER), true);
  assert.equal(startsAgain(tuning.ATTACK_BUFFER + 1), false);
  // A glance stun blocks the attack; the press waits for it to end. A bump stun does not block it.
  const glanced = unit("warrior", [100, HIGH], { stun: 4, regular: true });
  moveUnit(glanced, ATTACK, DEEP);
  assert.equal(glanced.attack, 0);
  assert.equal(glanced.attackBuffer, tuning.ATTACK_BUFFER);
  fly(glanced, 3, () => NEUTRAL, DEEP);
  assert.equal(glanced.attack, 0);
  moveUnit(glanced, NEUTRAL, DEEP);
  assert.equal(glanced.attack, 1);
  const bumped = unit("warrior", [100, HIGH], {
    stun: 15,
    vx: -tuning.STUN_SPEED,
  });
  moveUnit(bumped, ATTACK, DEEP);
  assert.equal(bumped.attack, 1);
  assert.equal(bumped.dashing, true);
  // Starting the dash clears the stun.
  assert.equal(bumped.stun, 0);
});

test("a Warrior's dash sets its speed each step, 20 u/s easing to 15, and carries it 5 u", () => {
  assert.equal(tuning.WARRIOR_DASH.length, tuning.WARRIOR_LETHAL);
  assert.ok(Math.abs((tuning.WARRIOR_DASH[0]! * 60) / tuning.UNIT - 20) < 0.01);
  assert.ok(
    Math.abs((tuning.WARRIOR_DASH[18]! * 60) / tuning.UNIT - 15) < 0.01,
  );
  for (let k = 1; k < tuning.WARRIOR_DASH.length; k += 1)
    assert.ok(tuning.WARRIOR_DASH[k]! <= tuning.WARRIOR_DASH[k - 1]!);
  const warrior = unit("warrior", [100, HIGH], {
    vx: -tuning.FLY_SPEED,
    facing: -1,
  });
  const from = warrior.x;
  // The stick opposes the motion, so the dash goes the way it faces; steering does nothing during it.
  moveUnit(warrior, control({ attack: true, right: true }), DEEP);
  assert.equal(warrior.dashing, true);
  assert.equal(warrior.facing, -1);
  assert.equal(warrior.vx, -tuning.WARRIOR_DASH[0]!);
  assert.equal(colliderOf(warrior), COLLIDERS.warriorDash);
  assert.equal(hitBoxesOf(warrior), HIT_BOXES.warriorAttack);
  assert.equal(weaponOf(warrior), WEAPONS.warrior);
  for (let step = 2; step <= tuning.WARRIOR_LETHAL; step += 1) {
    moveUnit(warrior, RIGHT, DEEP);
    assert.equal(warrior.vx, -tuning.WARRIOR_DASH[step - 1]!);
    assert.equal(warrior.facing, -1);
  }
  const reach = (from - warrior.x) / tuning.UNIT;
  assert.ok(reach > 5 && reach < 5.2, `dashed ${reach} u`);
  moveUnit(warrior, RIGHT, DEEP);
  assert.equal(warrior.dashing, false);
  assert.equal(warrior.facing, 1);
  // With the stick along the motion, or at rest, the dash goes the held way.
  const turned = unit("warrior", [100, HIGH], { facing: -1 });
  moveUnit(turned, control({ attack: true, right: true }), DEEP);
  assert.equal(turned.facing, 1);
  assert.equal(turned.vx, tuning.WARRIOR_DASH[0]!);
  // A speed gate does not change the dash.
  const fast = unit("warrior", [100, HIGH], { speed: true });
  moveUnit(fast, ATTACK, DEEP);
  assert.equal(fast.vx, tuning.WARRIOR_DASH[0]!);
});

test("a Queen's dash is a flat 16 u/s in her flat box, and out of a dive she drops 0.8 u first", () => {
  const queen = unit("queen", [100, HIGH]);
  moveUnit(queen, ATTACK, DEEP);
  assert.equal(queen.dashing, true);
  assert.equal(queen.vx, tuning.QUEEN_DASH);
  assert.ok(Math.abs((tuning.QUEEN_DASH * 60) / tuning.UNIT - 16) < 0.01);
  assert.equal(colliderOf(queen), COLLIDERS.queenDash);
  assert.equal(hitBoxesOf(queen), HIT_BOXES.queenDash);
  assert.equal(weaponOf(queen), WEAPONS.queenDash);
  fly(queen, tuning.QUEEN_LETHAL - 1, () => NEUTRAL, DEEP);
  assert.equal(queen.vx, tuning.QUEEN_DASH);
  assert.equal(queen.dashing, true);
  moveUnit(queen, NEUTRAL, DEEP);
  assert.equal(queen.dashing, false);
  assert.ok(queen.vx < tuning.QUEEN_DASH);
  const diver = unit("queen", [100, HIGH]);
  moveUnit(diver, control({ down: true }), DEEP);
  const y = diver.y;
  moveUnit(diver, control({ down: true, attack: true }), DEEP);
  assert.equal(diver.diving, false);
  assert.equal(diver.dashing, true);
  // The drop, then the step's own fall.
  assert.equal(diver.y, y + tuning.DASH_DROP + diver.vy);
  // Just above a floor there is no room to drop: she dashes from where she is.
  const low = unit("queen", [100, FLOOR - 4], { diving: true, downHeld: true });
  moveUnit(low, control({ down: true, attack: true }), FLAT);
  assert.equal(low.dashing, true);
  assert.ok(low.y <= FLOOR * tuning.S + COLLIDERS.queenDash.lift);
});

test("a dash arcs: gravity pulls it down and a flap during it lifts it", () => {
  const plain = airborne(),
    flapped = airborne();
  fly(plain, tuning.WARRIOR_LETHAL, (i) => (i === 0 ? ATTACK : NEUTRAL), DEEP);
  fly(
    flapped,
    tuning.WARRIOR_LETHAL,
    (i) => control({ attack: i === 0, pressed: i === 1 || i === 3 }),
    DEEP,
  );
  // Without a flap it has fallen about 2 u by the end; two flaps hold it up.
  const fell = (plain.y - HIGH * tuning.S) / tuning.UNIT;
  assert.ok(fell > 1.8 && fell < 2.6, `fell ${fell} u`);
  assert.equal(plain.vy, tuning.FLY_TERMINAL);
  assert.ok(flapped.y < HIGH * tuning.S, "the flapped dash rose");
  assert.equal(flapped.x, plain.x);
  assert.equal(flapped.dashing, true);
  // A dash from the ground runs along it, and a take-off during it lifts it off.
  const runner = unit("warrior", [100, FLOOR], { ground: 0 });
  fly(runner, 10, (i) => (i === 0 ? ATTACK : NEUTRAL));
  assert.equal(runner.dashing, true);
  assert.equal(runner.ground, 0);
  assert.equal(runner.vx, tuning.WARRIOR_DASH[9]!);
  moveUnit(runner, PRESS, FLAT);
  assert.equal(runner.ground, -1);
  assert.equal(runner.dashing, true);
});

test("a dash into a wall within the wall's height ends: a Warrior stays lethal to the end of its window, a Queen cools down at once", () => {
  const pillar = arena(rect({ x: 200, y: 150, w: 20, h: 115 }));
  const warrior = unit("warrior", [170, 230]);
  function dashEnd(fighter: Unit, limit: number) {
    let ended = 0;
    for (let step = 1; step <= limit && ended === 0; step += 1) {
      moveUnit(fighter, step === 1 ? ATTACK : NEUTRAL, pillar);
      if (!fighter.dashing) ended = step;
    }

    return ended;
  }
  let ended = dashEnd(warrior, 12);
  assert.ok(ended > 1 && ended < 12, `ended on step ${ended}`);
  assert.equal(warrior.x, 200 * tuning.S - tuning.WARRIOR_HALF);
  assert.equal(lethal(warrior), true);
  // In the air a Warrior bounces off the wall.
  assert.ok(warrior.vx < 0);
  fly(warrior, tuning.WARRIOR_LETHAL - ended, () => NEUTRAL, pillar);
  assert.equal(lethal(warrior), true);
  moveUnit(warrior, NEUTRAL, pillar);
  assert.equal(lethal(warrior), false);
  assert.equal(warrior.attack, tuning.WARRIOR_LETHAL + 1);

  const queen = unit("queen", [160, 230]);
  ended = dashEnd(queen, 16);
  assert.ok(ended > 1 && ended < 16, `ended on step ${ended}`);
  assert.equal(lethal(queen), false);
  assert.equal(queen.attack, tuning.QUEEN_LETHAL + 1);
  assert.equal(queen.vx, 0);
  assert.equal(colliderOf(queen), COLLIDERS.queenFly);
  assert.equal(fits(pillar, queen.x, queen.y, COLLIDERS.queenFly, 1), true);
  // Her cooldown runs from there: the next attack starts 19 steps later, not sooner.
  fly(
    queen,
    tuning.QUEEN_PERIOD - tuning.QUEEN_LETHAL - 1,
    () => ATTACK,
    pillar,
  );
  assert.notEqual(queen.attack, 1);
  moveUnit(queen, control({ attack: true, left: true }), pillar);
  assert.equal(queen.attack, 1);
});

const LEDGE = rect({ x: 200, y: 200, w: 60, h: 10 });

/** Dashes right from x = 170, held level with the feet at `y` subpixels, toward `wall` (and the floor). */
function dashAt(kind: "warrior" | "queen", y: number, wall = LEDGE): Unit {
  const map = arena(wall);
  const fighter = unit(kind, [170, 0]);
  fighter.y = y;
  for (let step = 1; step <= 12; step += 1) {
    // Gravity is cancelled so only the wall changes the height.
    fighter.vy = -tuning.FLY_GRAVITY;
    moveUnit(fighter, step === 1 ? ATTACK : NEUTRAL, map);
    if (!fighter.dashing) break;
  }
  return fighter;
}

test("a dash that meets a ledge: a Queen sticking out above is lifted onto it, a Warrior's dash ends", () => {
  // The Queen's flat box is 4.2 px tall, its bottom 7.4 px above her feet: here its top is above the ledge top.
  const lift = COLLIDERS.queenDash.lift;
  const queen = dashAt("queen", 201 * tuning.S + lift);
  assert.equal(queen.dashing, true);
  assert.equal(queen.y, 200 * tuning.S + lift);
  assert.ok(queen.x > 200 * tuning.S);
  // A Warrior sticking out above the ledge stops against it.
  const warrior = dashAt("warrior", 205 * tuning.S);
  assert.equal(warrior.dashing, false);
  assert.equal(warrior.x, 200 * tuning.S - tuning.WARRIOR_HALF);
  assert.equal(lethal(warrior), true);
});

test("a dash that meets the underside of a wall: a Queen slips under, a Warrior only when its lower quarter is below the wall's middle", () => {
  const lift = COLLIDERS.queenDash.lift;
  // Her box bottom is one pixel below the wall's bottom (210).
  const queen = dashAt("queen", 211 * tuning.S + lift);
  assert.equal(queen.dashing, true);
  assert.equal(queen.y, 210 * tuning.S + COLLIDERS.queenDash.height + lift);
  assert.ok(queen.x > 200 * tuning.S);
  // A Warrior's dash box is 12.5 px tall, so its lower quarter is 3.1 px. Against a platform 6 px thick (middle 203,
  // bottom 206): with its bottom at 207 the quarter starts at 203.9 and it slips under.
  const thin = rect({ x: 200, y: 200, w: 60, h: 6 });
  const box = COLLIDERS.warriorDash;
  const under = dashAt("warrior", 207 * tuning.S + box.lift, thin);
  assert.equal(under.dashing, true);
  assert.equal(under.y, 206 * tuning.S + box.height + box.lift);
  assert.ok(under.x > 200 * tuning.S);
  // With its bottom a hair below the platform's the quarter starts above the middle: the dash ends.
  const caught = dashAt("warrior", 206 * tuning.S + 50 + box.lift, thin);
  assert.equal(caught.dashing, false);
  assert.equal(caught.x, 200 * tuning.S - tuning.WARRIOR_HALF);
  // No room under the wall (5 px to the floor): the dash ends as well.
  const tight = dashAt(
    "warrior",
    261 * tuning.S + box.lift,
    rect({ x: 200, y: 240, w: 60, h: 20 }),
  );
  assert.equal(tight.dashing, false);
  assert.equal(tight.x, 200 * tuning.S - tuning.WARRIOR_HALF);
});

test("ending a dash by hand: a Queen goes to her cooldown, a sheathed sword stops being lethal, a finished dash is left alone", () => {
  const queen = unit("queen", [100, HIGH]);
  moveUnit(queen, ATTACK, DEEP);
  endDash(queen, DEEP);
  assert.equal(queen.dashing, false);
  assert.equal(queen.attack, tuning.QUEEN_LETHAL + 1);
  endDash(queen, DEEP);
  assert.equal(queen.attack, tuning.QUEEN_LETHAL + 1);
  const warrior = unit("warrior", [100, HIGH]);
  moveUnit(warrior, ATTACK, DEEP);
  endDash(warrior, DEEP);
  assert.equal(lethal(warrior), true);
  sheathe(warrior, DEEP);
  assert.equal(lethal(warrior), false);
  assert.equal(warrior.attack, tuning.WARRIOR_LETHAL + 1);
  const diver = unit("queen", [100, HIGH], { diving: true });
  sheathe(diver, DEEP);
  assert.equal(diver.diving, false);
  assert.equal(diver.attack, 0);
});

test("a Queen with no room for her flat box cannot dash, and one whose dash ends in a tight spot is put in the clear", () => {
  // A shaft 12 px wide: her dash box is 18.6 px long.
  const shaft = arena(
    rect({ x: 180, y: 100, w: 14, h: 165 }),
    rect({ x: 206, y: 100, w: 14, h: 165 }),
  );
  const stuck = unit("queen", [200, 240]);
  moveUnit(stuck, ATTACK, shaft);
  assert.equal(stuck.dashing, false);
  assert.equal(stuck.attack, 0);
  assert.equal(stuck.attackBuffer, tuning.ATTACK_BUFFER);
  // Close to a wall behind her she shifts forward to fit.
  const wall = arena(rect({ x: 180, y: 100, w: 14, h: 165 }));
  const near = unit("queen", [0, 240]);
  near.x = 194 * tuning.S + COLLIDERS.queenFly.half;
  const x = near.x;
  moveUnit(near, ATTACK, wall);
  assert.equal(near.dashing, true);
  assert.ok(near.x > x + tuning.QUEEN_DASH);
  // Dashing along the floor her feet are below it; when the dash ends she stands back on it.
  const runner = unit("queen", [100, FLOOR], { ground: 0 });
  fly(runner, tuning.QUEEN_LETHAL + 1, (i) => (i === 0 ? ATTACK : NEUTRAL));
  assert.equal(runner.dashing, false);
  assert.equal(
    fits(FLAT, runner.x, runner.y, colliderOf(runner, false), 1),
    true,
  );
  fly(runner, 30, () => NEUTRAL);
  assert.equal(runner.ground, 0);
  assert.equal(runner.y, FLOOR * tuning.S);
});
