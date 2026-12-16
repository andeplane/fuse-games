import test from "node:test";
import assert from "node:assert/strict";
import {
  COLLIDERS,
  GATE_LOCK,
  GATE_OFFER,
  GATE_STEPS,
  PILE_HEIGHT,
  QUEEN_LETHAL,
  RESPAWN_STEPS,
  WARRIOR_LETHAL,
  WEAPONS,
  FLAP_THRUST,
  FLY_GRAVITY,
  FLY_TERMINAL,
  S,
  TICK_HZ,
} from "../src/engine/index.js";
import { STREAK_LENGTH, dashStreak } from "../src/render/action-pose.js";
import { DOOR_SHUT_STEPS, gateDoor } from "../src/render/animation.js";
import { jumps } from "../src/render/flight-trace.js";
import { openingView, RULES, unitView, withUnit } from "./render-kit.js";

test("a Worker's jump is seen between two views, though its step was not shown", () => {
  const before = withUnit(openingView({ step: 10 }), 1, {
    kind: "worker",
    grounded: true,
    y: 100,
  });
  const up = (patch: Parameters<typeof unitView>[0] = {}, step = 11) =>
    withUnit({ ...before, step }, 1, { grounded: false, y: 97, ...patch });
  assert.deepEqual(jumps(before, up()), [1]);
  assert.deepEqual(jumps(before, up({ y: 88 }, 13)), [1], "three steps on");
  assert.deepEqual(jumps(before, up({}, 10)), [], "the same step again");
  assert.deepEqual(jumps(before, up({}, 9)), [], "a rollback");
  assert.deepEqual(jumps(before, up({ y: 103 })), [], "walked off an edge");
  assert.deepEqual(jumps(before, up({ y: 20 })), [], "moved, not jumped");
  assert.deepEqual(jumps(before, up({ grounded: true })), []);
  assert.deepEqual(jumps(before, up({ dead: true })), []);
  assert.deepEqual(jumps(before, up({ riding: true })), []);
  assert.deepEqual(jumps(before, up({ eaten: true })), []);
  assert.deepEqual(jumps(before, up({ depositing: true })), []);
  assert.deepEqual(jumps(before, up({ kind: "warrior" })), [], "wings flap");
  for (const patch of [
    { grounded: false },
    { dead: true },
    { depositing: true },
    { kind: "warrior" as const },
  ])
    assert.deepEqual(jumps(withUnit(before, 1, patch), up()), []);
  assert.deepEqual(jumps({ ...before, units: [] }, up()), []);
});

test("a gate glows for the half second of the offer, then shuts for the two it holds the Worker", () => {
  const at = (steps: number) => gateDoor(steps / GATE_STEPS, RULES);
  assert.deepEqual(at(0), { offer: 0, closed: 0, lock: 0 });
  assert.equal(GATE_OFFER / TICK_HZ, 0.5);
  assert.equal(GATE_LOCK / TICK_HZ, 2);
  const half = at(GATE_OFFER / 2);
  assert.ok(Math.abs(half.offer - 0.5) < 1e-9 && half.closed === 0);
  const last = at(GATE_OFFER - 1);
  assert.ok(last.offer < 1 && last.closed === 0, "still free to walk out");
  const taken = at(GATE_OFFER);
  assert.equal(taken.offer, 1);
  assert.ok(taken.closed > 0 && taken.closed < 1, "the doors start to shut");
  assert.ok(Math.abs(taken.lock) < 1e-9);
  const shut = at(GATE_OFFER + DOOR_SHUT_STEPS);
  assert.equal(shut.closed, 1);
  assert.ok(Math.abs(at(GATE_OFFER + GATE_LOCK / 2).lock - 0.5) < 1e-9);
  assert.deepEqual(at(GATE_STEPS), { offer: 1, closed: 1, lock: 1 });
  assert.deepEqual(gateDoor(7, RULES), { offer: 1, closed: 1, lock: 1 });
  assert.deepEqual(gateDoor(-1, RULES), { offer: 0, closed: 0, lock: 0 });
});

test("the rule values a view carries are the engine's, in art pixels and steps", () => {
  const { rules } = openingView();
  assert.equal(rules, RULES, "one frozen object serves every view");
  assert.ok(Object.isFrozen(rules));
  assert.deepEqual(rules, {
    tickHz: TICK_HZ,
    respawnSteps: RESPAWN_STEPS,
    pileHeight: PILE_HEIGHT / S,
    lethalSteps: { queen: QUEEN_LETHAL, warrior: WARRIOR_LETHAL },
    dashLift: {
      queen: COLLIDERS.queenDash.lift / S,
      warrior: COLLIDERS.warriorDash.lift / S,
    },
    diveTip: Math.max(...WEAPONS.queenDive.map((box) => box.y + box.hh)) / S,
    flapThrust: FLAP_THRUST / S,
    flyGravity: FLY_GRAVITY / S,
    flyTerminal: FLY_TERMINAL / S,
    gateOffer: GATE_OFFER,
    gateLock: GATE_LOCK,
    gateSteps: GATE_STEPS,
  });
});

test("a dash trails three lines over the body, long at the start and short at the end", () => {
  const start = dashStreak(1, WARRIOR_LETHAL, 2, 12, 6);
  assert.equal(start.length, 3);
  assert.deepEqual(
    start.map((line) => line.up),
    [2, 7, 12],
  );
  assert.equal(start[1]?.length, STREAK_LENGTH);
  assert.equal(start[1]?.back, 6, "the middle one starts at the body");
  assert.ok((start[0]?.length ?? 99) < STREAK_LENGTH);
  assert.ok((start[0]?.back ?? 0) > 6);
  const end = dashStreak(WARRIOR_LETHAL, WARRIOR_LETHAL, 2, 12, 6);
  assert.ok(end.every((line) => line.length >= 2 && line.length <= 3));
  assert.deepEqual(dashStreak(0, WARRIOR_LETHAL, 2, 12, 6), []);
  assert.deepEqual(
    dashStreak(WARRIOR_LETHAL + 1, WARRIOR_LETHAL, 2, 12, 6),
    [],
  );
  assert.equal(dashStreak(3, QUEEN_LETHAL, 6, 12, 9).length, 3);
});
