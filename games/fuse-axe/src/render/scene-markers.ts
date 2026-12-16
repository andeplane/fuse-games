import { VIEW_W } from "../engine/view-kit.js";
import { blit, type Pen } from "./pen.js";
import { UNLIT, type Palette } from "./pixel/palette.js";
import { type Sprite } from "./pixel/sprite.js";
import { SEAT_COLORS } from "./seat-colors.js";
import type { SpriteBaker } from "./pixel/surface.js";
import type { Standing } from "./scene-figures.js";

/** A mask (`#` on) drawn `scale` times its size in gold (`D`), outlined, with a pink drop below and right if `drop`. */
function signSprite(mask: readonly string[], scale: number, drop: boolean) {
  const on = (x: number, y: number) =>
    mask[Math.floor((y - 1) / scale)]?.[Math.floor((x - 1) / scale)] === "#";
  const under = (x: number, y: number) => drop && on(x - 1, y - 1);
  const near = (x: number, y: number) =>
    [-1, 0, 1].some((dx) =>
      [-1, 0, 1].some((dy) => on(x + dx, y + dy) || under(x + dx, y + dy)),
    );
  const pad = drop ? 3 : 2;
  const [w, h] = [mask[0]!.length * scale + pad, mask.length * scale + pad];
  const rows = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) =>
      on(x, y) ? "D" : under(x, y) ? "P" : near(x, y) ? "k" : ".",
    ).join(""),
  );
  const palette = { k: UNLIT.k!, D: UNLIT.D!, P: UNLIT.P! };
  return { w, h, ax: 0, ay: 0, palette, rows } satisfies Sprite;
}
/** "GO →", flashing at the right when a wave is cleared: its top-left corner, and the 60 Hz frames it shows and hides. */
export const GO_SIGN = signSprite(
  [
    ".####..###.....#..",
    "#.....#...#....##.",
    "#.###.#...#..#####",
    "#...#.#...#....##.",
    ".###...###.....#..",
  ],
  2,
  true,
);
export const GO_AT = [VIEW_W - GO_SIGN.w - 10, 28] as const;
export const GO_FLASH = 20;

/**
 * A hero's marker: a small chevron in its seat's colour, `MARKER_GAP` pixels over the top of its idle frame (a rider's,
 * of its seated one).
 */
export const MARKER = signSprite(["#####", ".###.", "..#.."], 1, false);
export const MARKER_GAP = 3;
const SEAT_SWAPS: readonly Palette[] = SEAT_COLORS.map((D) => ({ D }));
export function drawMarkers<Image>(
  field: Pen<Image>,
  baker: SpriteBaker<Image>,
  standing: readonly Standing[],
) {
  for (const { y, z, sx, marker } of standing) {
    if (!marker) continue;
    const { seat, crown } = marker;
    const swap = SEAT_SWAPS[seat % SEAT_SWAPS.length];
    const m = baker.bake(MARKER, { swap });
    const top = y - z - crown - MARKER_GAP - m.h;
    blit(field, m.image, m.w, m.h, sx - (m.w >> 1), top);
  }
}
export function drawGo<Image>(
  pen: Pen<Image>,
  baker: SpriteBaker<Image>,
  frame: number,
) {
  if (Math.floor(frame / GO_FLASH) % 2 === 0) {
    const sign = baker.bake(GO_SIGN);
    blit(pen, sign.image, sign.w, sign.h, GO_AT[0], GO_AT[1]);
  }
}
