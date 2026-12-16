import { length } from "./math.js";
import { breakBlock, collect, explode } from "./powers.js";
import { BALL_SPEED, DT, type Ball, type Base } from "./state.js";
import { firstHit, type Hit, type Flight } from "./sweep.js";

function centersAt({ state, translations }: Flight, elapsed: number) {
  return new Map(
    state.bases.map((base) => {
      const move = translations.get(base.id)!;
      return [
        base.id,
        { x: base.x + move.vx * elapsed, y: base.y + move.vy * elapsed },
      ] as const;
    }),
  );
}
function paddleHit(
  { state, ball, events }: Flight,
  h: Hit,
  base: Base,
  centers: ReturnType<typeof centersAt>,
) {
  const bomb = ball.bomb;
  if (bomb) explode(state, ball, events, base, centers);
  ball.owner = base.id;
  base.saves++;
  if (
    !bomb &&
    base.stickyUntil > state.tick &&
    !state.balls.some((b) => b.held === base.id)
  ) {
    ball.held = base.id;
    ball.heldUntil = state.tick + 60;
    ball.vx = ball.vy = 0;
    events.push({
      kind: "paddle",
      x: ball.x,
      y: ball.y,
      slot: base.slot,
    });
    return true;
  }
  // Modest spin; contact reflection includes the moving surface's velocity.
  ball.vx += -h.ny * base.steer * 55;
  ball.vy += h.nx * base.steer * 55;
  return false;
}
function reflect(ball: Ball, h: Hit) {
  const dot = ball.vx * h.nx + ball.vy * h.ny - (h.surfaceNormal ?? 0);
  ball.vx -= 2 * dot * h.nx;
  ball.vy -= 2 * dot * h.ny;
}
function normalize(ball: Ball, h: Hit) {
  const speed = BALL_SPEED,
    magnitude = length(ball.vx, ball.vy) || 1;
  ball.vx = (ball.vx / magnitude) * speed;
  ball.vy = (ball.vy / magnitude) * speed;
  if (h.kind === "paddle") {
    // Enforce separation AFTER speed normalization, including radial/tip motion.
    const minimum = Math.max(80, (h.surfaceNormal ?? 0) + 20);
    if (ball.vx * h.nx + ball.vy * h.ny < minimum) {
      const tangent =
        (Math.sign(-ball.vx * h.ny + ball.vy * h.nx) || 1) *
        Math.sqrt(speed * speed - minimum * minimum);
      ball.vx = h.nx * minimum - h.ny * tangent;
      ball.vy = h.ny * minimum + h.nx * tangent;
    }
  }
  ball.x += h.nx * 0.002;
  ball.y += h.ny * 0.002;
}
function bounce(flight: Flight, h: Hit, elapsed: number) {
  const { state, ball, pending, events } = flight;
  if (h.kind === "core" && h.base) pending.add(h.base.id);
  const centers = centersAt(flight, elapsed);
  if (h.kind === "block" && h.base && h.blockIndex !== undefined) {
    breakBlock(state, ball, h.base, h.blockIndex);
    if (ball.bomb) explode(state, ball, events, undefined, centers);
  }
  reflect(ball, h);
  if (h.kind === "paddle" && h.base && paddleHit(flight, h, h.base, centers))
    return false;
  normalize(ball, h);
  events.push({
    kind: h.kind,
    x: ball.x,
    y: ball.y,
    slot: h.base?.slot ?? -1,
  });
  return true;
}
export function fly(flight: Flight) {
  const { state, ball, events } = flight;
  let remaining = DT,
    elapsed = 0;
  for (let count = 0; count < 8 && remaining > 1e-8; count++) {
    const hit = firstHit(flight, { remaining, elapsed });
    const dt = hit?.t ?? remaining;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    remaining -= dt;
    elapsed += dt;
    if (!hit) break;
    if (hit.pickup) {
      collect(state, ball, hit.pickup, events);
      continue;
    }
    if (!bounce(flight, hit, elapsed)) return;
  }
}
