import { block, circle, paddle, wall, type Contact } from "./collision.js";
import { length } from "./math.js";
import { ARENA_MAPS } from "./maps.js";
import {
  BALL_RADIUS,
  CORE,
  paddleMotion,
  paddleScale,
  PICKUP_RADIUS,
  type ArenaState,
  type Ball,
  type Base,
  type Impact,
  type Pickup,
} from "./state.js";

export interface Hit extends Contact {
  kind: Impact["kind"];
  base?: Base;
  blockIndex?: number;
  pickup?: Pickup;
}
export interface Translation {
  vx: number;
  vy: number;
}
export interface Flight {
  state: ArenaState;
  ball: Ball;
  pending: Set<string>;
  events: Impact[];
  translations: ReadonlyMap<string, Translation>;
}
interface Interval {
  elapsed: number;
  remaining: number;
}
type Take = (
  contact: Contact | undefined,
  kind: Hit["kind"],
  base?: Base,
  blockIndex?: number,
) => void;
const relative = (ball: Ball, move: Translation) => ({
  ...ball,
  vx: ball.vx - move.vx,
  vy: ball.vy - move.vy,
});
const moving = (contact: Contact | undefined, move: Translation) =>
  contact && {
    ...contact,
    surfaceNormal:
      (contact.surfaceNormal ?? 0) +
      contact.nx * move.vx +
      contact.ny * move.vy,
  };
function checkBase(
  base: Base,
  { ball, state, pending, translations }: Flight,
  { elapsed, remaining }: Interval,
  take: Take,
) {
  if (!base.alive) return;
  const move = translations.get(base.id)!,
    centerX = base.x + move.vx * elapsed,
    centerY = base.y + move.vy * elapsed,
    translatedBall = relative(ball, move),
    translationSpeed = length(move.vx, move.vy),
    { omega, radialSpeed } = paddleMotion(base, translationSpeed);
  if (base.stunUntil <= state.tick)
    take(
      moving(
        paddle(
          translatedBall,
          {
            x: centerX,
            y: centerY,
            angle: base.angle + omega * elapsed,
            omega,
            radius: base.radius + radialSpeed * elapsed,
            radialSpeed,
            scale: paddleScale(base),
          },
          remaining,
        ),
        move,
      ),
      "paddle",
      base,
    );
  base.blocks.forEach((b, i) => {
    if (b.alive)
      take(
        moving(
          block(
            translatedBall,
            { x: centerX + b.x, y: centerY + b.y },
            remaining,
          ),
          move,
        ),
        "block",
        base,
        i,
      );
  });
  if (!pending.has(base.id))
    take(
      moving(
        circle(
          translatedBall,
          { x: centerX, y: centerY, radius: CORE + BALL_RADIUS },
          remaining,
        ),
        move,
      ),
      "core",
      base,
    );
}
function checkPickups(
  { state, ball }: Flight,
  remaining: number,
  hit: Hit | undefined,
) {
  if (ball.owner)
    for (const pickup of state.pickups) {
      const c =
        length(ball.x - pickup.x, ball.y - pickup.y) <=
        PICKUP_RADIUS + BALL_RADIUS
          ? { t: 0, nx: 0, ny: 0 }
          : circle(
              ball,
              { x: pickup.x, y: pickup.y, radius: PICKUP_RADIUS + BALL_RADIUS },
              remaining,
            );
      if (c && (!hit || c.t < hit.t - 1e-9))
        hit = { ...c, kind: "pickup", pickup };
    }
  return hit;
}
export function firstHit(flight: Flight, interval: Interval) {
  const { ball, state } = flight;
  const { remaining } = interval;
  let hit: Hit | undefined;
  const take = (
    c: Contact | undefined,
    kind: Hit["kind"],
    base?: Base,
    blockIndex?: number,
  ) => {
    if (c && (!hit || c.t < hit.t - 1e-9))
      hit = { ...c, kind, base, blockIndex };
  };
  take(wall(ball, remaining), "wall");
  for (const bumper of ARENA_MAPS[state.mapId].bumpers)
    take(
      circle(
        ball,
        { x: bumper.x, y: bumper.y, radius: bumper.radius + BALL_RADIUS },
        remaining,
      ),
      "bumper",
    );
  hit = checkPickups(flight, remaining, hit);
  for (const base of state.bases) checkBase(base, flight, interval, take);
  return hit;
}
