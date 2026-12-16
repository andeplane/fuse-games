import test from "node:test";
import assert from "node:assert/strict";
import {
  FREE_WORKSHOP,
  applyMachine,
  createMachine,
  stepPhysics,
} from "../src/game/machine.js";

// The 38 × 64 drop tube turns sideways in the editor. A marble of radius
// nine starts three pixels short of the opening and travels four in a tick.
function sweep(direction: -1 | 1, height: number) {
  const machine = createMachine(FREE_WORKSHOP);
  const tube = { x: 320, y: 200 };
  assert.ok(applyMachine(machine, { type: "place", kind: "pipe", ...tube }));
  const pipe = machine.parts[0]!;
  assert.ok(applyMachine(machine, { type: "rotate", id: pipe.id }));
  const x = tube.x - direction * 44;
  assert.ok(
    applyMachine(machine, {
      type: "place",
      kind: "ball",
      x,
      y: tube.y + height,
    }),
  );
  assert.ok(applyMachine(machine, { type: "run" }));
  const marble = machine.bodies[0]!;
  marble.vx = direction * 4;
  stepPhysics(machine);
  return { marble, activated: machine.active.includes(pipe.id) };
}

test("a rotated tube carries the marble out of the opposite end in either direction", () => {
  for (const direction of [-1, 1] as const) {
    const { marble, activated } = sweep(direction, 18);
    assert.ok(activated);
    assert.equal(marble.x, 320 + direction * (32 + 9 + 1));
    assert.equal(marble.y, 200);
    assert.equal(marble.vx, direction * 4);
    assert.equal(marble.vy, 0);
  }
});

test("a marble passing just outside the bore keeps falling", () => {
  for (const direction of [-1, 1] as const) {
    const { marble, activated } = sweep(direction, 20);
    assert.equal(activated, false);
    assert.equal(marble.x, 320 - direction * 40);
    assert.ok(marble.y > 220);
    assert.ok(marble.vy > 0);
  }
});
