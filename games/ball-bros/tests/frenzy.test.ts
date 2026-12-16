import test from "node:test";
import assert from "node:assert/strict";
import {
  BALL_SPEED,
  DT,
  FORMATION_OMEGA,
  FORMATION_START,
  FRENZY,
  FRENZY_BALL_INTERVAL,
  MAX_BALLS,
  PADDLE_MAX,
  SUBSTEPS,
  formationPosition,
  insideArena,
  placeFormation,
} from "../src/engine/state.js";
import { step } from "../src/engine/step.js";
import { atTick } from "./frenzy-setup.js";

const TAU = Math.PI * 2;
test("the rotating formation follows the inset octagon without overlapping defenses", () => {
  const turn = Math.ceil(TAU / (FORMATION_OMEGA * DT));
  for (let count = 2; count <= 5; count++) {
    for (let offset = 0; offset <= turn; offset += 29) {
      const centers = Array.from({ length: count }, (_, index) =>
        formationPosition(count, index, FORMATION_START + offset),
      );
      for (const center of centers)
        for (let angle = 0; angle < TAU; angle += 0.08)
          assert.ok(
            insideArena(
              center.x + Math.cos(angle) * (PADDLE_MAX + 13),
              center.y + Math.sin(angle) * (PADDLE_MAX + 13),
            ),
          );
      const next = formationPosition(count, 0, FORMATION_START + offset + 1);
      assert.ok(
        Math.hypot(next.x - centers[0]!.x, next.y - centers[0]!.y) / DT < 20,
      );
      for (let i = 0; i < centers.length; i++)
        for (let j = i + 1; j < centers.length; j++)
          assert.ok(
            Math.hypot(
              centers[i]!.x - centers[j]!.x,
              centers[i]!.y - centers[j]!.y,
            ) >
              2 * (PADDLE_MAX + 13),
          );
    }
  }
});

test("Frenzy starts on its exact tick, moves held defenses and adds bounded neutral balls", () => {
  const state = atTick(FRENZY - 2),
    before = { x: state.bases[0]!.x, y: state.bases[0]!.y };
  step(state);
  assert.deepEqual({ x: state.bases[0]!.x, y: state.bases[0]!.y }, before);
  const events = step(state);
  assert.equal(state.tick, FRENZY);
  assert.notDeepEqual({ x: state.bases[0]!.x, y: state.bases[0]!.y }, before);
  assert.ok(events.some((event) => event.kind === "frenzy"));
  const pressure = state.balls.at(-1)!;
  assert.equal(state.balls.length, 3);
  assert.equal(pressure.owner, null);
  assert.equal(pressure.held, null);
  assert.ok(Math.abs(Math.hypot(pressure.vx, pressure.vy) - BALL_SPEED) < 1e-8);
  const held = state.balls[0]!,
    base = state.bases[0]!;
  assert.equal(held.held, base.id);
  assert.ok(
    Math.abs(Math.hypot(held.x - base.x, held.y - base.y) - base.radius - 13) <
      1e-8,
  );

  state.tick = FRENZY + FRENZY_BALL_INTERVAL - 1;
  state.formationStep = state.tick * SUBSTEPS;
  placeFormation(state);
  step(state);
  assert.equal(state.balls.length, 4);
  while (state.balls.length < MAX_BALLS)
    state.balls.push({ ...pressure, id: state.balls.length });
  state.tick += FRENZY_BALL_INTERVAL - 1;
  state.formationStep = state.tick * SUBSTEPS;
  placeFormation(state);
  step(state);
  assert.equal(state.balls.length, MAX_BALLS);
});
