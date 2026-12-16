import { cos, length, sin, wrap } from "./math.js";
import { spawnFrenzyBall, spawnPowers } from "./powers.js";
import {
  BALL_SPEED,
  COUNTDOWN,
  DT,
  formationPosition,
  LIMIT,
  paddleMotion,
  SUBSTEPS,
  type ArenaState,
  type Ball,
  type Base,
  type Impact,
} from "./state.js";
import { type Flight, type Translation } from "./sweep.js";
import { fly } from "./flight.js";

function setTranslations(state: ArenaState) {
  const translations = new Map<string, Translation>();
  state.bases.forEach((base, index) => {
    const start = formationPosition(
        state.bases.length,
        index,
        state.formationStep,
      ),
      end = formationPosition(
        state.bases.length,
        index,
        state.formationStep + 1,
      );
    base.x = start.x;
    base.y = start.y;
    translations.set(base.id, {
      vx: (end.x - start.x) / DT,
      vy: (end.y - start.y) / DT,
    });
  });
  return translations;
}
function heldPosition(ball: Ball, base: Base) {
  ball.x = base.x + cos(base.angle) * (base.radius + 13);
  ball.y = base.y + sin(base.angle) * (base.radius + 13);
}
function moveBall(flight: Flight) {
  const { state, ball, events } = flight;
  if (ball.held) {
    const base = state.bases.find((b) => b.id === ball.held)!;
    heldPosition(ball, base);
    if (
      state.phase === "playing" &&
      (base.launch || state.tick >= ball.heldUntil)
    ) {
      ball.held = null;
      ball.vx = cos(base.angle) * BALL_SPEED;
      ball.vy = sin(base.angle) * BALL_SPEED;
      events.push({
        kind: "launch",
        x: ball.x,
        y: ball.y,
        slot: base.slot,
      });
    }
  }
  if (!ball.held && state.phase === "playing") fly(flight);
}
function moveBases(
  state: ArenaState,
  pending: Set<string>,
  translations: ReadonlyMap<string, Translation>,
) {
  for (const base of state.bases) {
    if (pending.has(base.id)) {
      base.alive = false;
      base.steer = 0;
      base.radial = 0;
      base.blocks.forEach((b) => (b.alive = false));
    }
    if (base.alive) {
      const translation = translations.get(base.id)!,
        motion = paddleMotion(base, length(translation.vx, translation.vy));
      base.angle = wrap(base.angle + motion.omega * DT);
      base.radius = motion.radius;
    }
    const index = state.bases.indexOf(base),
      end = formationPosition(
        state.bases.length,
        index,
        state.formationStep + 1,
      );
    base.x = end.x;
    base.y = end.y;
  }
  state.formationStep++;
}
function releaseBalls(state: ArenaState, pending: Set<string>) {
  for (const ball of state.balls) {
    if (ball.owner && pending.has(ball.owner)) ball.owner = null;
    if (ball.held && pending.has(ball.held)) {
      ball.held = null;
      ball.vx = BALL_SPEED;
      ball.vy = 0;
    }
    if (ball.held) {
      const base = state.bases.find((b) => b.id === ball.held)!;
      heldPosition(ball, base);
    }
  }
}
export function step(state: ArenaState): Impact[] {
  if (state.phase === "over") return [];
  state.tick++;
  if (state.tick >= COUNTDOWN) state.phase = "playing";
  spawnPowers(state);
  const events: Impact[] = [];
  if (spawnFrenzyBall(state))
    events.push({
      kind: "frenzy",
      x: 500,
      y: 500,
      slot: -1,
    });
  for (let sub = 0; sub < SUBSTEPS; sub++) {
    const translations = setTranslations(state);
    const pending = new Set<string>();
    for (const ball of [...state.balls]) {
      moveBall({ state, ball, pending, events, translations });
    }
    moveBases(state, pending, translations);
    releaseBalls(state, pending);
    const alive = state.bases.filter((b) => b.alive);
    if (alive.length <= 1) {
      state.phase = "over";
      state.winner = alive[0]?.id ?? null;
      break;
    }
  }
  state.bases.forEach((b) => (b.launch = false));
  if (state.tick >= LIMIT + COUNTDOWN) {
    state.phase = "over";
    state.winner = null;
  }
  return events;
}
