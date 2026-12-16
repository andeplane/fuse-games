import { INK, hexA } from "./palette.js";
export const BOARD_WIDTH = 960;
export const BOARD_HEIGHT = 540;
export const clamp01 = (value: number) =>
  value < 0 ? 0 : value > 1 ? 1 : value;

export const riderLabel = (names: readonly string[], slot: number) =>
  (names[slot] || `RIDER ${slot + 1}`).toUpperCase();

/** Text with a dark edge. */
export const ink = (
  c: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string,
) => {
  c.lineJoin = "round";
  c.lineWidth = 4;
  c.strokeStyle = hexA(INK, 0.85);
  c.strokeText(text, x, y);
  c.fillStyle = fill;
  c.fillText(text, x, y);
};
