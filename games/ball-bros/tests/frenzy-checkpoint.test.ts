import test from "node:test";
import assert from "node:assert/strict";
import {
  BALL_SPEED,
  COUNTDOWN,
  FRENZY,
  LIMIT,
  placeFormation,
  control,
} from "../src/engine/state.js";
import { step } from "../src/engine/step.js";
import { decodeArena, encodeArena } from "../src/engine/codec.js";
import { botControl } from "../src/engine/bots.js";
import { view } from "../src/engine/view.js";
import { present } from "../src/app/presenter.js";
import { atTick } from "./frenzy-setup.js";

test("a Frenzy checkpoint resumes to the same outcomes and HUD warning is authoritative", () => {
  const state = atTick(FRENZY - 101, 5);
  let hud = present(view(state.tick, "match", state), "p0")!;
  assert.equal(hud.toast, "SPACE TO LAUNCH");
  for (const ball of state.balls) {
    ball.held = null;
    ball.vx = BALL_SPEED;
    ball.vy = 0;
  }
  step(state);
  hud = present(view(state.tick, "match", state), "p0")!;
  assert.match(hud.toast, /FUSE FRENZY IN 5/);
  for (let i = 0; i < 100; i++) {
    for (const base of state.bases)
      control(state, base.id, botControl(state, base));
    step(state);
  }
  hud = present(view(state.tick, "match", state), "p0")!;
  assert.match(hud.toast, /BASES ON THE MOVE/);
  const restored = decodeArena(encodeArena(state))!;
  assert.ok(restored);
  const malformed = encodeArena(state);
  malformed[1] = state.formationStep - 1;
  assert.equal(decodeArena(malformed), undefined);
  for (let i = 0; i < 240 && state.phase !== "over"; i++) {
    for (const world of [state, restored]) {
      for (const base of world.bases)
        control(world, base.id, botControl(world, base));
      step(world);
    }
    assert.deepEqual(restored, state);
  }
});

test("timeout checkpoints require the final simulation substep", () => {
  const state = atTick(COUNTDOWN + LIMIT);
  state.phase = "over";
  state.winner = null;
  assert.deepEqual(decodeArena(encodeArena(state)), state);

  state.formationStep--;
  placeFormation(state);
  assert.equal(decodeArena(encodeArena(state)), undefined);
});
