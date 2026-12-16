import type { WorldView } from "../../engine/view.js";
import { GATE_X, footholds } from "../../engine/view-kit.js";
import {
  DANGER,
  DECK,
  DECK_FACE,
  DECK_LINE,
  GATE,
  INK,
  NIGHT,
  PIT,
  PIT_DEEP,
  TEXT,
  hexA,
  laneColor,
} from "../palette.js";
import { BOARD_WIDTH as W, BOARD_HEIGHT as H, clamp01 } from "../scoreboard.js";
import { FRONT_Y, DEPTH, BACK_Y, sx, FACE } from "./projection.js";

// ---- the backdrop: the chamber, the pit and the deck ----
export const backdrop = (
  c: CanvasRenderingContext2D,
  now: number,
  { gutterX, gutterY }: Gutter,
) => {
  const sky = c.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, INK);
  sky.addColorStop(0.55, NIGHT);
  sky.addColorStop(1, "#12082e");
  c.fillStyle = sky;
  c.fillRect(
    -40 - gutterX,
    -40 - gutterY,
    W + 80 + 2 * gutterX,
    H + 80 + 2 * gutterY,
  );
  // Far pillars of the chamber, with a strip light each.
  const columns = Math.ceil(gutterX / 150);
  for (let i = -columns; i < 7 + columns; i++) {
    const x = 60 + i * 150;
    c.fillStyle = hexA("#0f2257", 0.55);
    c.fillRect(x, 40, 34, BACK_Y - 40);
    c.fillStyle = hexA(
      i % 2 ? PIT : "#16e7ff",
      0.16 + 0.05 * Math.sin(now / 700 + i),
    );
    c.fillRect(x + 14, 52, 6, BACK_Y - 70);
  }
  // The pit's glow rising from below, strongest on the left where the deck ends.
  const glow = c.createRadialGradient(120, H + 40, 20, 120, H + 40, 520);
  glow.addColorStop(0, hexA(PIT, 0.75));
  glow.addColorStop(0.5, hexA(PIT_DEEP, 0.55));
  glow.addColorStop(1, hexA(PIT_DEEP, 0));
  c.fillStyle = glow;
  c.fillRect(-40 - gutterX, 0, W + 80 + 2 * gutterX, H + 40 + gutterY);
  plasma(c, now, { gutterX, gutterY });
};
interface Gutter {
  gutterX: number;
  gutterY: number;
}
function plasma(
  c: CanvasRenderingContext2D,
  now: number,
  { gutterX, gutterY }: Gutter,
) {
  // Plasma in the pit: chunky bands that slide and pulse.
  const strips = Math.ceil(gutterX / 30);
  for (let row = 0; row < 9 + Math.ceil(gutterY / 12); row++) {
    const y = FRONT_Y + FACE + 10 + row * 12;
    for (let col = -strips; col < 34 + strips; col++) {
      const wave =
        Math.sin(col * 0.6 + now / (420 + row * 35) + row * 1.7) +
        Math.sin(col * 0.23 - now / 900 + row);
      if (wave < 0.2) continue;
      c.fillStyle = hexA(
        row % 2 ? PIT : "#ff8ad1",
        clamp01(0.1 + wave * 0.16 + row * 0.03),
      );
      c.fillRect(-20 + col * 30 + ((row * 13) % 30), y, 24, 6);
    }
  }
}

function drawDeck(c: CanvasRenderingContext2D, lanes: number) {
  const far = W + 120;
  // The side face under the front edge, and the end face over the pit.
  c.fillStyle = DECK_FACE;
  c.beginPath();
  c.moveTo(sx(0, FRONT_Y), FRONT_Y);
  c.lineTo(far, FRONT_Y);
  c.lineTo(far, FRONT_Y + FACE);
  c.lineTo(sx(0, FRONT_Y), FRONT_Y + FACE);
  c.closePath();
  c.fill();
  c.fillStyle = "#050c26";
  c.beginPath();
  c.moveTo(sx(0, FRONT_Y), FRONT_Y);
  c.lineTo(sx(0, BACK_Y), BACK_Y);
  c.lineTo(sx(0, BACK_Y), BACK_Y + FACE);
  c.lineTo(sx(0, FRONT_Y), FRONT_Y + FACE);
  c.closePath();
  c.fill();
  // The top.
  const top = c.createLinearGradient(0, BACK_Y, 0, FRONT_Y);
  top.addColorStop(0, "#0a1538");
  top.addColorStop(1, DECK);
  c.fillStyle = top;
  c.beginPath();
  c.moveTo(sx(0, BACK_Y), BACK_Y);
  c.lineTo(far, BACK_Y);
  c.lineTo(far, FRONT_Y);
  c.lineTo(sx(0, FRONT_Y), FRONT_Y);
  c.closePath();
  c.fill();
  // Lane lines, back to front.
  c.lineWidth = 2;
  for (let lane = 0; lane <= lanes; lane++) {
    const y = BACK_Y + (DEPTH * lane) / lanes;
    c.strokeStyle = hexA(DECK_LINE, lane === 0 || lane === lanes ? 0.9 : 0.4);
    c.beginPath();
    c.moveTo(sx(0, y), y);
    c.lineTo(far, y);
    c.stroke();
  }
  // Each lane wears its rider's colour along the deck.
  for (let lane = 0; lane < lanes; lane++) {
    const y0 = BACK_Y + (DEPTH * lane) / lanes,
      y1 = BACK_Y + (DEPTH * (lane + 1)) / lanes;
    c.fillStyle = hexA(laneColor(lane), 0.05);
    c.beginPath();
    c.moveTo(sx(0, y0), y0);
    c.lineTo(far, y0);
    c.lineTo(far, y1);
    c.lineTo(sx(0, y1), y1);
    c.closePath();
    c.fill();
  }
}
function markings(c: CanvasRenderingContext2D, view: WorldView, now: number) {
  const cross = (
    x: number,
    color: string,
    width: number,
    dash: number[] = [],
  ) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.setLineDash(dash);
    c.beginPath();
    c.moveTo(sx(x, BACK_Y), BACK_Y);
    c.lineTo(sx(x, FRONT_Y), FRONT_Y);
    c.stroke();
    c.setLineDash([]);
  };
  // Footholds: the start line, then one for every hit a rider can take, redder toward the edge.
  const steps = footholds(view.maxHits);
  steps.forEach((x, index) => {
    const danger = steps.length > 1 ? index / (steps.length - 1) : 0;
    cross(
      x,
      index === 0
        ? hexA(TEXT, 0.5)
        : hexA(danger > 0.99 ? DANGER : "#ffb347", 0.35 + danger * 0.45),
      index === 0 ? 3 : 2,
      index === 0 ? [] : [6, 6],
    );
  });
  // The flip gate.
  const flipping = view.surges.some((surge) => surge.flips);
  cross(
    GATE_X,
    hexA(GATE, flipping ? 0.55 + 0.35 * Math.sin(now / 70) : 0.22),
    flipping ? 4 : 2,
    [3, 9],
  );
  // The edge over the pit: a hazard strip that pulses.
  cross(0, hexA(PIT, 0.7 + 0.3 * Math.sin(now / 240)), 5);
  cross(10, hexA(DANGER, 0.5), 2, [8, 6]);
}
export function deck(
  c: CanvasRenderingContext2D,
  view: WorldView,
  { now, flow }: { now: number; flow: number },
) {
  drawDeck(c, view.riders.length);
  markings(c, view, now);
  // Rail lights along the front and back edges, running with the surges.
  for (const y of [BACK_Y, FRONT_Y])
    for (let i = -1; i < 14; i++) {
      const x = ((((i * 90 - flow) % 1260) + 1260) % 1260) - 60;
      if (x < 0) continue;
      c.fillStyle = hexA("#16e7ff", 0.5);
      c.fillRect(sx(x, y) - 7, y - 2, 14, 4);
    }
}
