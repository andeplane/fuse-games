import test from "node:test";
import assert from "node:assert/strict";
import {
  COLLIDERS,
  colliderOf,
  hitBoxesOf,
  lethal,
  weaponOf,
  HIT_BOXES,
  WEAPONS,
} from "../src/engine/shapes.js";
import * as tuning from "../src/engine/tuning.js";
import { NEUTRAL, halfOf, heightOf } from "../src/engine/index.js";
import { moveUnit, approach, fits, moveBody } from "../src/engine/motion.js";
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
  HIGH,
  DEEP,
} from "./engine-motion-kit.js";

test("a Queen's dive starts on the down press in the air at 20 u/s at once and ends on release", () => {
  const queen = unit("queen", [100, HIGH], { vy: -tuning.FLY_MAX_RISE });
  queen.flaps[0] = 9;
  const dive = control({ down: true, right: true });
  moveUnit(queen, dive, DEEP);
  assert.equal(queen.diving, true);
  // No onset: the climb is gone and she falls at the full speed on the first step.
  assert.equal(queen.vy, tuning.DIVE_SPEED);
  assert.ok(Math.abs((tuning.DIVE_SPEED * 60) / tuning.UNIT - 20) < 0.01);
  assert.equal(queen.y, HIGH * tuning.S + tuning.DIVE_SPEED);
  assert.deepEqual(queen.flaps, [0, 0, 0, 0, 0]);
  assert.equal(lethal(queen), true);
  assert.equal(weaponOf(queen), WEAPONS.queenDive);
  assert.equal(hitBoxesOf(queen), HIT_BOXES.queenDive);
  // A press does nothing while diving, and she steers quickly.
  fly(queen, 12, () => ({ ...dive, pressed: true, held: true }), DEEP);
  assert.equal(queen.flapped, false);
  assert.equal(queen.vy, tuning.DIVE_SPEED);
  assert.equal(queen.vx, tuning.FLY_SPEED);
  moveUnit(queen, RIGHT, DEEP);
  assert.equal(queen.diving, false);
  assert.equal(queen.vy, tuning.FLY_TERMINAL);
  assert.equal(lethal(queen), false);
  // No cooldown: she may dive again on the next press.
  moveUnit(queen, dive, DEEP);
  assert.equal(queen.diving, true);
});

test("a dive ends on landing, needs a new press, and only a Queen in the air and not glanced can dive", () => {
  const queen = unit("queen", [100, FLOOR - 60]);
  const down = control({ down: true });
  fly(queen, 80, () => down);
  assert.equal(queen.ground, 0);
  assert.equal(queen.diving, false);
  assert.equal(queen.y, FLOOR * tuning.S);
  // Down still held on the ground, then a take-off: no dive without a fresh press.
  fly(queen, 10, (i) => control({ down: true, pressed: i === 0 }));
  assert.equal(queen.ground, -1);
  assert.equal(queen.diving, false);
  moveUnit(queen, NEUTRAL, FLAT);
  moveUnit(queen, down, FLAT);
  assert.equal(queen.diving, true);
  const warrior = unit("warrior", [200, 60]);
  moveUnit(warrior, down, FLAT);
  assert.equal(warrior.diving, false);
  // A glance stun blocks the dive; a bump stun does not.
  const glanced = unit("queen", [100, 100], { stun: 5, regular: true });
  moveUnit(glanced, down, FLAT);
  assert.equal(glanced.diving, false);
  const bumped = unit("queen", [100, 100], { stun: 5 });
  moveUnit(bumped, down, FLAT);
  assert.equal(bumped.diving, true);
});

test("a dive that clips a platform corner slides past it when she is barely moving sideways", () => {
  const ledge = arena(rect({ x: 200, y: 200, w: 60, h: 6 }));
  const half = COLLIDERS.queenFly.half;
  // Two pixels of her box are over the platform's left end.
  const clip = (vx: number): Unit => {
    const queen = unit("queen", [0, 150], { vx });
    queen.x = 200 * tuning.S - half + 2 * tuning.S;
    fly(queen, 40, () => control({ down: true }), ledge);
    return queen;
  };
  const slid = clip(0);
  assert.equal(slid.ground, 0);
  assert.equal(slid.y, FLOOR * tuning.S);
  assert.ok(slid.x <= 200 * tuning.S - half);
  // Deeper over the edge she lands on it.
  const landed = unit("queen", [0, 150]);
  landed.x = 200 * tuning.S - half + 5 * tuning.S;
  fly(landed, 30, () => control({ down: true }), ledge);
  assert.equal(landed.ground, 1);
  // Clipping the right end slides the other way.
  const right = unit("queen", [0, 150]);
  right.x = 260 * tuning.S + half - 2 * tuning.S;
  fly(right, 40, () => control({ down: true }), ledge);
  assert.equal(right.ground, 0);
  assert.ok(right.x >= 260 * tuning.S + half);
  // Moving sideways fast there is no nudge.
  const fast = unit("queen", [0, 198], { vx: tuning.FLY_SPEED, diving: true });
  fast.x = 200 * tuning.S - half + tuning.S;
  fast.downHeld = true;
  moveUnit(fast, control({ down: true, right: true }), ledge);
  assert.equal(fast.ground, 1);
});

test("walls stop a unit from either side, a platform above stops a jump, and a flying Warrior bounces off a wall", () => {
  const pillar = arena(
    rect({ x: 200, y: 200, w: 20, h: 65 }),
    rect({ x: 300, y: 243, w: 60, h: 6 }),
  );
  const fromLeft = unit("worker", [180, FLOOR], { ground: 0 });
  fly(fromLeft, 40, () => RIGHT, pillar);
  assert.equal(fromLeft.x, 200 * tuning.S - tuning.WORKER_HALF);
  assert.equal(fromLeft.vx, 0);
  const fromRight = unit("worker", [240, FLOOR], { ground: 0 });
  fly(fromRight, 40, () => LEFT, pillar);
  assert.equal(fromRight.x, 220 * tuning.S + tuning.WORKER_HALF);
  const under = unit("worker", [330, FLOOR], { ground: 0 });
  let top = under.y;
  fly(
    under,
    30,
    (i) => {
      top = Math.min(top, under.y);
      return control({ pressed: i === 0, held: true });
    },
    pillar,
  );
  assert.equal(top, 249 * tuning.S + tuning.WORKER_HEIGHT);
  assert.equal(under.jumping, false);
  // Restitution 0.6 for a Warrior in the air, none for a Queen or a walker.
  const warrior = unit("warrior", [190, 230], { vx: tuning.FLY_SPEED });
  let hit = 0;
  for (let i = 0; i < 10 && hit === 0; i += 1) {
    moveUnit(warrior, RIGHT, pillar);
    if (warrior.vx < 0) hit = warrior.vx;
  }
  assert.equal(hit, -Math.trunc((tuning.FLY_SPEED * 3) / 5));
  const queen = unit("queen", [190, 230], { vx: tuning.FLY_SPEED });
  fly(queen, 20, () => RIGHT, pillar);
  assert.equal(queen.x, 200 * tuning.S - halfOf("queen"));
  assert.equal(queen.vx, 0);
});

test("a wall that ends at the screen edge also stops a unit coming across the wrap", () => {
  const edge = arena(rect({ x: 460, y: 200, w: 20, h: 65 }));
  const worker = unit("worker", [12, FLOOR], { ground: 0 });
  fly(worker, 40, () => LEFT, edge);
  assert.equal(worker.x, tuning.WORKER_HALF);
  const body = {
    x: 478 * tuning.S,
    y: 100 * tuning.S,
    vx: 4 * tuning.S,
    vy: 0,
  };
  const box = { half: 3 * tuning.S, height: 6 * tuning.S, lift: 0, shift: 0 };
  const contact = moveBody(body, box, 1, edge);
  assert.deepEqual(contact, { wall: -1, ceiling: false, ground: -1 });
  assert.equal(body.x, 2 * tuning.S);
  // The contact names the wall it ran into.
  const blocked = {
    x: 455 * tuning.S,
    y: 240 * tuning.S,
    vx: 4 * tuning.S,
    vy: 0,
  };
  assert.equal(moveBody(blocked, box, 1, edge).wall, 1);
  assert.equal(blocked.x, 457 * tuning.S);
  // A shifted, lifted box is placed by its own sides and bottom.
  const lifted = {
    half: 3 * tuning.S,
    height: 6 * tuning.S,
    lift: 4 * tuning.S,
    shift: 2 * tuning.S,
  };
  const low = { x: 100 * tuning.S, y: 266 * tuning.S, vx: 0, vy: 4 * tuning.S };
  assert.equal(moveBody(low, lifted, -1, edge).ground, 0);
  assert.equal(low.y, (FLOOR + 4) * tuning.S);
  assert.equal(fits(edge, 100 * tuning.S, 268 * tuning.S, lifted, 1), true);
  assert.equal(fits(edge, 100 * tuning.S, 270 * tuning.S, lifted, 1), false);
  assert.equal(fits(edge, 100 * tuning.S, 5 * tuning.S, box, 1), false);
  assert.equal(fits(edge, 456 * tuning.S, 240 * tuning.S, lifted, 1), false);
  assert.equal(fits(edge, 456 * tuning.S, 240 * tuning.S, lifted, -1), true);
});

test("body sizes and the approach helper", () => {
  // The boxes at 11 px a unit: a Worker is 6 by 13, a Warrior 6 by 16, a Queen 5 by 21 standing.
  const size = (kind: Unit["kind"]): [number, number] => [
    Math.round((2 * halfOf(kind)) / tuning.S),
    Math.round(heightOf(kind) / tuning.S),
  ];
  assert.deepEqual(size("worker"), [6, 13]);
  assert.deepEqual(size("warrior"), [6, 16]);
  assert.deepEqual(size("queen"), [5, 21]);
  assert.equal(heightOf("warrior"), tuning.WARRIOR_HEIGHT);
  assert.equal(heightOf("queen"), tuning.QUEEN_HEIGHT);
  assert.equal(approach(0, 10, 4), 4);
  assert.equal(approach(8, 10, 4), 10);
  assert.equal(approach(10, 0, 4), 6);
  assert.equal(approach(2, 0, 4), 0);
});

test("a Queen is shorter in the air, and under a low ceiling she keeps the box she flew in with", () => {
  const queen = unit("queen", [100, FLOOR], { ground: 0 });
  assert.equal(colliderOf(queen), COLLIDERS.queen);
  queen.ground = -1;
  assert.equal(colliderOf(queen), COLLIDERS.queenFly);
  // A gap of 19 px: taller than the flying box (16.5), lower than the standing one (21).
  const low = arena(rect({ x: 80, y: FLOOR - 19 - 6, w: 60, h: 6 }));
  const crawler = unit("queen", [100, FLOOR], { ground: 0 });
  fly(crawler, 120, () => RIGHT, low);
  assert.ok(crawler.x > 145 * tuning.S, "walked out from under the ledge");
  assert.equal(crawler.ground, 0);
  assert.equal(crawler.y, FLOOR * tuning.S);
  // Standing tall outside, she does not fit under it.
  fly(crawler, 120, () => LEFT, low);
  assert.equal(crawler.x, 140 * tuning.S + halfOf("queen"));
  const worker = unit("worker", [100, FLOOR], { ground: 0 });
  assert.equal(colliderOf(worker), COLLIDERS.worker);
  assert.equal(hitBoxesOf(worker), HIT_BOXES.workerStand);
  worker.vx = 5;
  assert.equal(hitBoxesOf(worker), HIT_BOXES.workerMove);
  worker.riding = true;
  assert.equal(hitBoxesOf(worker), HIT_BOXES.workerRide);
  assert.equal(lethal(worker), false);
  assert.deepEqual(weaponOf(worker), []);
  const warrior = unit("warrior", [100, FLOOR], { ground: 0 });
  assert.equal(hitBoxesOf(warrior), HIT_BOXES.warriorStand);
  warrior.ground = -1;
  warrior.vy = -5;
  assert.equal(hitBoxesOf(warrior), HIT_BOXES.warriorRise);
  warrior.vy = 5;
  assert.equal(hitBoxesOf(warrior), HIT_BOXES.warriorFall);
  assert.equal(hitBoxesOf(queen), HIT_BOXES.queenFly);
  queen.ground = 0;
  assert.equal(hitBoxesOf(queen), HIT_BOXES.queenStand);
});
