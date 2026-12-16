import type { SurgeView } from "../../engine/view.js";
import {
  HIGH,
  HIGH_BOTTOM,
  HIGH_TOP,
  LOW_TOP,
  TALL,
  TALL_TOP,
} from "../../engine/view-kit.js";
import {
  GATE,
  INK,
  PIXEL_FONT,
  SURGE_CORE,
  SURGE_HIGH,
  SURGE_LOW,
  SURGE_TALL,
  hexA,
} from "../palette.js";
import { FRONT_Y, BACK_Y, sx, Y_SCALE, FACE } from "./projection.js";

// ---- a surge: a wall of charge across every lane ----
/** What a surge strikes, bottom to top: a low one on the deck, a high one floating, a tall one from the deck up. */
const band = (kind: number): [number, number] =>
  kind === HIGH
    ? [HIGH_BOTTOM * Y_SCALE, HIGH_TOP * Y_SCALE]
    : kind === TALL
      ? [3, TALL_TOP * Y_SCALE]
      : [3, LOW_TOP * Y_SCALE - 2];
const surgeColor = (surge: SurgeView, now: number) => {
  if (surge.kind === TALL) return SURGE_TALL;
  const own = surge.kind === HIGH ? SURGE_HIGH : SURGE_LOW;
  if (!surge.flips) return own;
  // About to flip: it flickers toward the colour it will be.
  return Math.floor(now / 90) % 2
    ? own
    : surge.kind === HIGH
      ? SURGE_LOW
      : SURGE_HIGH;
};
/** The part of a surge crossing one lane, from the lane's back line to its front line. */
export const surgeSlice = (
  c: CanvasRenderingContext2D,
  surge: SurgeView,
  { y0, y1, now, dim }: { y0: number; y1: number; now: number; dim: number },
) => {
  const [low, high] = band(surge.kind);
  const color = surgeColor(surge, now);
  const blocks = 3;
  for (let i = 0; i < blocks; i++) {
    const a = y0 + ((y1 - y0) * i) / blocks,
      b = y0 + ((y1 - y0) * (i + 1)) / blocks;
    const flicker =
      0.55 + 0.45 * Math.sin(now / 45 + surge.id * 7.3 + a * 0.31 + i * 2.1);
    c.fillStyle = hexA(
      color,
      (surge.kind === HIGH ? 0.5 : 0.35 + 0.3 * flicker) * dim,
    );
    c.beginPath();
    c.moveTo(sx(surge.x, a), a - high);
    c.lineTo(sx(surge.x, b), b - high);
    c.lineTo(sx(surge.x, b), b - low);
    c.lineTo(sx(surge.x, a), a - low);
    c.closePath();
    c.fill();
    // The hot core, a little ragged.
    const mid = (low + high) / 2 + (flicker - 0.5) * 6;
    c.fillStyle = hexA(SURGE_CORE, (0.6 + 0.4 * flicker) * dim);
    c.fillRect(sx(surge.x, (a + b) / 2) - 3, (a + b) / 2 - mid - 3, 6, 6);
  }
  c.strokeStyle = hexA(color, 0.95 * dim);
  c.lineWidth = 3;
  for (const height of [low, high]) {
    c.beginPath();
    c.moveTo(sx(surge.x, y0), y0 - height);
    c.lineTo(sx(surge.x, y1), y1 - height);
    c.stroke();
  }
};
/** What goes with a surge once: its glow on the deck, its carriages on the rails and the arrow that says what to do. */
export const surgeTrim = (
  c: CanvasRenderingContext2D,
  surge: SurgeView,
  { now, dim }: { now: number; dim: number },
) => {
  const color = surgeColor(surge, now);
  const floating = surge.kind === HIGH;
  // A low surge burns along the deck; a high one only throws a thin shadow there, so the gap under it reads.
  c.strokeStyle = hexA(floating ? INK : color, (floating ? 0.45 : 0.3) * dim);
  c.lineWidth = floating ? 5 : 14;
  c.beginPath();
  c.moveTo(sx(surge.x, BACK_Y), BACK_Y);
  c.lineTo(sx(surge.x, FRONT_Y), FRONT_Y);
  c.stroke();
  const [low, high] = band(surge.kind);
  for (const y of [BACK_Y, FRONT_Y]) {
    const x = sx(surge.x, y);
    // The carriage on each rail: a block at the surge's height, on a thin mast when it rides high.
    c.fillStyle = hexA(color, 0.55 * dim);
    if (floating) c.fillRect(x - 1, y - low, 3, low);
    c.fillStyle = hexA(color, dim);
    c.fillRect(x - 5, y - high - 4, 10, high - low + 6);
    c.fillStyle = hexA(SURGE_CORE, dim);
    c.fillRect(x - 2, y - high - 4, 4, 4);
  }
  c.fillStyle = hexA(color, dim);
  arrow(c, surge, dim);
};
function arrow(c: CanvasRenderingContext2D, surge: SurgeView, dim: number) {
  // An arrow under the front carriage: up for a surge to jump, down for one to duck.
  const ax = sx(surge.x, FRONT_Y),
    ay = FRONT_Y + FACE + 12,
    up = surge.kind !== HIGH;
  c.beginPath();
  c.moveTo(ax, ay + (up ? -8 : 8));
  c.lineTo(ax + 9, ay + (up ? 6 : -6));
  c.lineTo(ax - 9, ay + (up ? 6 : -6));
  c.closePath();
  c.fill();
  if (surge.flips) {
    c.font = `8px ${PIXEL_FONT}`;
    c.textAlign = "center";
    c.fillStyle = hexA(GATE, dim);
    c.fillText("FLIP", ax, ay + 26);
  }
}
