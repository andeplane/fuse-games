import test from "node:test";
import assert from "node:assert/strict";
import {
  BALL_RADIUS,
  BALL_SPEED,
  CORE,
  FRENZY,
  PADDLE_THICK,
  SUBSTEPS,
  formationPosition,
} from "../src/engine/state.js";
import { step } from "../src/engine/step.js";
import { decodeArena, encodeArena } from "../src/engine/codec.js";
import { explode } from "../src/engine/powers.js";
import { atTick } from "./frenzy-setup.js";

function translatedContact(kind: "core" | "paddle", ahead: boolean) {
  const state = atTick(FRENZY - 1),
    base = state.bases[0]!,
    ball = state.balls[1]!,
    end = formationPosition(2, 0, state.formationStep + SUBSTEPS),
    dx = end.x - base.x,
    dy = end.y - base.y,
    magnitude = Math.hypot(dx, dy),
    nx = dx / magnitude,
    ny = dy / magnitude;
  base.blocks.forEach((block) => (block.alive = false));
  if (kind === "core") base.stunUntil = FRENZY + 2;
  else base.angle = Math.atan2(ny, nx);
  const radius =
    kind === "core"
      ? CORE + BALL_RADIUS
      : base.radius + PADDLE_THICK + BALL_RADIUS;
  Object.assign(ball, {
    x: base.x + nx * radius * (ahead ? 1 : -1) + nx * (ahead ? 0.25 : -0.25),
    y: base.y + ny * radius * (ahead ? 1 : -1) + ny * (ahead ? 0.25 : -0.25),
    vx: 0,
    vy: 0,
    held: null,
    owner: kind === "paddle" ? null : "p1",
  });
  return { state, base, ball };
}

test("translated cores and paddles sweep into balls and ignore balls they move away from", () => {
  const core = translatedContact("core", true);
  step(core.state);
  assert.equal(core.base.alive, false);
  assert.ok(core.state.formationStep < core.state.tick * SUBSTEPS);
  assert.deepEqual(decodeArena(encodeArena(core.state)), core.state);

  const away = translatedContact("core", false);
  step(away.state);
  assert.equal(away.base.alive, true);

  const paddle = translatedContact("paddle", true);
  const events = step(paddle.state);
  assert.ok(events.some((event) => event.kind === "paddle"));
  assert.equal(paddle.ball.owner, paddle.base.id);
  assert.ok(Number.isFinite(paddle.ball.vx) && Number.isFinite(paddle.ball.vy));
  assert.ok(
    Math.abs(Math.hypot(paddle.ball.vx, paddle.ball.vy) - BALL_SPEED) < 1e-8,
  );
});

test("a translating armor block sweeps a stationary ball before the core", () => {
  const state = atTick(FRENZY - 1),
    base = state.bases[0]!,
    ball = state.balls[1]!,
    end = formationPosition(2, 0, state.formationStep + SUBSTEPS),
    dx = end.x - base.x,
    dy = end.y - base.y,
    magnitude = Math.hypot(dx, dy),
    nx = dx / magnitude,
    ny = dy / magnitude,
    target = base.blocks.reduce((best, block) =>
      block.x * nx + block.y * ny > best.x * nx + best.y * ny ? block : best,
    );
  base.stunUntil = FRENZY + 2;
  Object.assign(ball, {
    x: base.x + target.x + nx * (6 + BALL_RADIUS + 0.25),
    y: base.y + target.y + ny * (6 + BALL_RADIUS + 0.25),
    vx: 0,
    vy: 0,
    held: null,
    owner: null,
  });
  assert.ok(step(state).some((event) => event.kind === "block"));
  assert.equal(target.alive, false);
  assert.equal(base.alive, true);
  assert.ok(Math.abs(Math.hypot(ball.vx, ball.vy) - BALL_SPEED) < 1e-8);
});

test("bomb splash uses each moving base's impact-time center", () => {
  const state = atTick(FRENZY),
    base = state.bases[1]!,
    block = base.blocks[0]!,
    ball = state.balls[0]!,
    shifted = { x: base.x + 50, y: base.y };
  ball.held = null;
  ball.bomb = true;
  ball.x = shifted.x + block.x;
  ball.y = shifted.y + block.y;
  explode(state, ball, [], undefined, new Map([[base.id, shifted]]));
  assert.equal(block.alive, false);
});
