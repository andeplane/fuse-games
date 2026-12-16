import type { BallView } from "../engine/view.js";
import { BALL_RADIUS } from "../engine/view-kit.js";
import { BALL, BALL_HOT, PIXEL_FONT, hexA } from "./palette.js";
import type { SceneArt } from "./scene.js";
const TAU = Math.PI * 2;

export interface TrailPoint {
  x: number;
  y: number;
  at: number;
}

export function drawBall(
  trail: readonly TrailPoint[],
  art: () => SceneArt,
  ballSquash: number,
  c: CanvasRenderingContext2D,
  ball: BallView,
  now: number,
): void {
  // A short fading trail while it flies fast.
  const speed = Math.hypot(ball.vx, ball.vy);
  for (const [i, point] of trail.entries()) {
    const age = (now - point.at) / 140;
    if (age >= 1) continue;
    const alpha =
      (1 - age) * 0.22 * Math.min(1, speed / 5) * ((i + 1) / trail.length);
    c.fillStyle = hexA(BALL, alpha);
    c.beginPath();
    c.arc(point.x, point.y, BALL_RADIUS * (0.55 + 0.4 * (1 - age)), 0, TAU);
    c.fill();
  }
  const image = art().ball;
  const squashX = 1 + ballSquash,
    squashY = 1 - ballSquash;
  c.save();
  c.translate(ball.x, ball.y);
  c.scale(squashX, squashY);
  c.shadowColor = BALL;
  c.shadowBlur = 16;
  c.rotate(ball.spin * TAU * 4);
  if (image) {
    c.drawImage(
      image,
      -BALL_RADIUS,
      -BALL_RADIUS,
      BALL_RADIUS * 2,
      BALL_RADIUS * 2,
    );
  } else {
    c.fillStyle = BALL;
    c.beginPath();
    c.arc(0, 0, BALL_RADIUS, 0, TAU);
    c.fill();
    c.shadowBlur = 0;
    c.strokeStyle = hexA(BALL_HOT, 0.9);
    c.lineWidth = 3;
    for (const angle of [0, TAU / 3, (2 * TAU) / 3]) {
      c.beginPath();
      c.arc(
        Math.cos(angle) * 22,
        Math.sin(angle) * 22,
        26,
        angle + 2.2,
        angle + 4.1,
      );
      c.stroke();
    }
  }
  c.restore();
}

/** The ball above the top edge (there is no ceiling): a marker where it will come back down. */
export function drawBallMarker(
  c: CanvasRenderingContext2D,
  ball: BallView,
): void {
  if (ball.y + BALL_RADIUS > 0) return;
  const height = Math.round(-ball.y);
  c.fillStyle = BALL;
  c.beginPath();
  c.moveTo(ball.x, 6);
  c.lineTo(ball.x - 10, 22);
  c.lineTo(ball.x + 10, 22);
  c.closePath();
  c.fill();
  c.font = `10px ${PIXEL_FONT}`;
  c.textAlign = "center";
  c.fillText(`${height}`, ball.x, 38);
}
