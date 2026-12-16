import type { WorldView } from "../engine/view.js";
import {
  BALL_RADIUS,
  COURT_H,
  MAX_TOUCHES,
  serveSeconds,
} from "../engine/view-kit.js";
import {
  BALL,
  INK,
  PIXEL_FONT,
  SIDE,
  SIDE_LIGHT,
  WHITE,
  hexA,
} from "./palette.js";
import type { Hue } from "./scene-teams.js";
import type { Effects } from "./effects.js";
const TAU = Math.PI * 2;

interface Status {
  view: WorldView;
  outcome: WorldView | null;
  labels: readonly string[];
  now: number;
  hues: readonly [Hue, Hue];
}

function drawScores(c: CanvasRenderingContext2D, status: Status): void {
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  for (const side of [0, 1] as const) drawSide(c, status, side);
}

function drawSide(
  c: CanvasRenderingContext2D,
  { view, outcome, labels, now, hues }: Status,
  side: 0 | 1,
): void {
  const W = view.court.width;
  const x = side === 0 ? W / 4 : (3 * W) / 4,
    hue = hues[side];
  c.font = `44px ${PIXEL_FONT}`;
  c.shadowColor = SIDE[hue];
  c.shadowBlur = 16;
  c.fillStyle = WHITE;
  const score =
    view.format === "2v2v2" ? outcome?.points[hue] : outcome?.score[side];
  c.fillText(String(score ?? "–"), x, 78);
  c.shadowBlur = 0;
  c.font = `10px ${PIXEL_FONT}`;
  c.fillStyle = SIDE_LIGHT[hue];
  c.fillText(labels[side]!.toUpperCase(), x, 100);
  // The serving side has a ball beside its score.
  if (view.server === side && view.phase !== "over") {
    const bx = x + (side === 0 ? -58 : 58),
      bounce = Math.abs(Math.sin(now / 260)) * 4;
    c.fillStyle = BALL;
    c.shadowColor = BALL;
    c.shadowBlur = 10;
    c.beginPath();
    c.arc(bx, 60 - bounce, 8, 0, TAU);
    c.fill();
    c.shadowBlur = 0;
  }
  // Touches used this rally: three pips.
  const used =
    view.blobs.find((blob) => blob.side === side && !blob.benched)?.touches ??
    0;
  for (let i = 0; i < MAX_TOUCHES; i++) {
    const px = x - 16 + i * 16;
    c.beginPath();
    c.arc(px, 116, 4.5, 0, TAU);
    if (i < used) {
      c.fillStyle = i === MAX_TOUCHES - 1 ? WHITE : SIDE[hue];
      c.fill();
    } else {
      c.strokeStyle = hexA(SIDE[hue], 0.55);
      c.lineWidth = 1.5;
      c.stroke();
    }
  }
}

function drawRule(c: CanvasRenderingContext2D, view: WorldView): void {
  const W = view.court.width;
  // The rule, low on the sand: the top of the court is where a high ball's marker shows.
  c.font = `9px ${PIXEL_FONT}`;
  c.fillStyle = hexA(INK, 0.55);
  const rule =
    view.format === "2v2v2"
      ? view.scoring === "rally"
        ? `KING OF THE COURT · FIRST TO ${view.target}`
        : `KING OF THE COURT · ONLY THE KING SIDE SCORES · FIRST TO ${view.target}`
      : view.scoring === "rally"
        ? `QUICK · FIRST TO ${view.target}`
        : `CLASSIC · FIRST TO ${view.target}`;
  c.fillText(rule, W / 2 + 1, COURT_H - 13);
  c.fillStyle = hexA(WHITE, 0.7);
  c.fillText(rule, W / 2, COURT_H - 14);
}

function drawServe(
  c: CanvasRenderingContext2D,
  { view, outcome, now, hues }: Status,
): void {
  const W = view.court.width;
  if (view.phase === "serve") {
    if (
      outcome &&
      outcome.pointCounter === view.pointCounter &&
      view.matchPoint !== -1
    ) {
      const pulse = 0.6 + 0.4 * Math.sin(now / 160);
      c.font = `14px ${PIXEL_FONT}`;
      c.fillStyle = hexA(SIDE[hues[view.matchPoint]], pulse);
      c.fillText("MATCH POINT", W / 2, 160);
    }
    const seconds = serveSeconds(view);
    if (seconds <= 3 && view.remaining > 0) {
      c.font = `16px ${PIXEL_FONT}`;
      c.fillStyle = hexA(WHITE, 0.85);
      c.fillText(String(seconds), view.ball.x, view.ball.y - BALL_RADIUS - 14);
    }
  }
}

export function drawHud(
  c: CanvasRenderingContext2D,
  status: Status,
  effects: Effects,
  calm: boolean,
): void {
  drawScores(c, status);
  drawRule(c, status.view);
  drawServe(c, status);
  const W = status.view.court.width;
  const { now } = status;
  const { banner } = effects;
  if (banner) {
    const age = now - banner.at;
    if (age > banner.ms) effects.banner = undefined;
    else {
      const grow = calm ? 1 : Math.min(1, age / 140);
      const fade = Math.min(1, (banner.ms - age) / 300);
      c.save();
      c.globalAlpha = fade;
      c.translate(W / 2, 230);
      c.scale(0.7 + 0.3 * grow, 0.7 + 0.3 * grow);
      c.font = `30px ${PIXEL_FONT}`;
      c.shadowColor = banner.color;
      c.shadowBlur = 24;
      c.fillStyle = WHITE;
      c.fillText(banner.text, 0, 0);
      c.shadowBlur = 0;
      c.font = `13px ${PIXEL_FONT}`;
      c.fillStyle = banner.color;
      c.fillText(banner.sub, 0, 34);
      c.restore();
    }
  }
}
