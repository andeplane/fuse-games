import { type Rect } from "./maps.js";

export const W = 640,
  H = 360,
  RIDER = 9,
  BALL = 8;
export const squared = (n: number) => n * n;
export const rect = (x: number, y: number, w: number, h: number): Rect => ({
  x,
  y,
  w,
  h,
});
export const flip = (r: Rect): Rect => ({ ...r, x: W - r.x - r.w });
