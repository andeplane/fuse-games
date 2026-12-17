import { Img } from "./image.js";
import { hash, vnoise } from "./noise.js";
import { portrait } from "./portraits.js";
import { hpBar } from "./effects.js";
import { bolt, type PixelRect } from "./shape.js";
import { SPELL_ICONS } from "./spell-icons.js";

export { bolt };
export * from "./spell-icons.js";
export { logo } from "./logo.js";

/** Noisy brushed steel over a box, seeded by `s`. */
export function steelFill(
  img: Img,
  { x, y, width: w, height: h }: PixelRect,
  s = 1,
): void {
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const n =
        hash(x + i, y + j, s) * 0.5 +
        vnoise(x + i, y + j, 5, s) * 0.3 +
        hash(0, y + j, s + 2) * 0.2;
      img.px(
        x + i,
        y + j,
        n < 0.38 ? "#585c60" : n < 0.6 ? "#62666a" : "#6c7074",
      );
    }
}

/** A recessed dark slot, lit on its bottom and right edges. */
export function bay(img: Img, { x, y, width: w, height: h }: PixelRect): void {
  img.rect(x, y, w, h, "#101010");
  img.rect(x + 1, y + 1, w - 2, h - 2, "#16181a");
  img.rect(x + 1, y + 1, w - 2, 1, "#26292c");
  img.rect(x + 1, y + 1, 1, h - 2, "#26292c");
  img.rect(x, y + h, w + 1, 1, "#9a9ea2");
  img.rect(x + w, y, 1, h + 1, "#9a9ea2");
}

/**
 * A scaled copy of `src` tinted by a 6×3 grid of sector owners (`R`, `B` or neutral), with the sector grid and a white
 * camera box.
 */
export function minimap(
  img: Img,
  src: Img,
  { x, y, width: w, height: h }: PixelRect,
  owners: readonly string[] = ["RRRNBB", "RRRBBB", "RRNNBB"],
): void {
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      img.px(x + i, y + j, src.sample((i * src.w) / w, (j * src.h) / h));
      const o = owners[Math.floor((j * 3) / h)]?.charAt(
        Math.floor((i * 6) / w),
      );
      img.px(
        x + i,
        y + j,
        o === "R"
          ? [200, 48, 28, 110]
          : o === "B"
            ? [42, 90, 208, 110]
            : [255, 255, 255, 30],
      );
    }
  for (let k = 1; k < 6; k++)
    for (let j = 0; j < h; j += 2)
      img.px(x + Math.round((k * w) / 6), y + j, [0, 0, 0, 120]);
  for (let k = 1; k < 3; k++)
    for (let i = 0; i < w; i += 2)
      img.px(x + i, y + Math.round((k * h) / 3), [0, 0, 0, 120]);
  img.rect(x + 22, y + 14, 18, 1, "#ffffff");
  img.rect(x + 22, y + 26, 18, 1, "#ffffff");
  img.rect(x + 22, y + 14, 1, 13, "#ffffff");
  img.rect(x + 39, y + 14, 1, 13, "#ffffff");
}

/** The 480×58 bottom HUD strip: portrait, bars, four spell slots (W cooling down, R gold), info bay and minimap of `field`. */
export function hudBottom(field: Img): Img {
  const img = new Img(480, 58);
  steelFill(img, { x: 0, y: 0, width: 480, height: 58 }, 3);
  img.rect(0, 0, 480, 1, "#101010");
  img.rect(0, 1, 480, 1, "#b0b4b8");
  img.rect(0, 57, 480, 1, "#101010");
  for (const sx of [150, 302, 392]) {
    img.rect(sx, 2, 1, 55, "#2a2e32");
    img.rect(sx + 1, 2, 1, 55, "#9a9ea2");
  }
  for (const sx of [3, 146, 154, 298, 306, 388, 396, 475]) {
    bolt(img, sx, 4);
    bolt(img, sx, 52);
  }
  bay(img, { x: 5, y: 5, width: 46, height: 48 });
  portrait(img, 6, 6, "brick", "red");
  bay(img, { x: 55, y: 5, width: 90, height: 48 });
  hpBar(img, { x: 70, y: 29, width: 70, fraction: 0.72 });
  hpBar(img, { x: 70, y: 38, width: 70, fraction: 0.55 }, "#4fb6e8");
  hpBar(img, { x: 70, y: 47, width: 70, fraction: 0.38 }, "#f8d030");
  SPELL_ICONS.forEach((f, i) => {
    const bx = 158 + i * 35;
    bay(img, { x: bx, y: 9, width: 32, height: 32 });
    f(img, bx + 1, 10);
  });
  // Cooldown shade on W.
  img.rect(194, 10, 30, 30, [0, 0, 0, 150]);
  img.rect(194, 10, 30, 12, [0, 0, 0, 60]);
  // Gold frame on the ultimate.
  img.rect(262, 8, 34, 1, "#f8d030");
  img.rect(262, 42, 34, 1, "#f8d030");
  img.rect(262, 8, 1, 35, "#f8d030");
  img.rect(295, 8, 1, 35, "#f8d030");
  bay(img, { x: 310, y: 5, width: 76, height: 48 });
  bay(img, { x: 398, y: 4, width: 78, height: 50 });
  minimap(img, field, { x: 399, y: 5, width: 76, height: 48 });
  return img;
}

export type FrameKind = "steel" | "lit" | "gold" | "bay";
export const FRAME_KINDS: readonly FrameKind[] = [
  "steel",
  "lit",
  "gold",
  "bay",
];
/** Frame tiles are 12×12 nine-slice sources: 1px outline, 1px bevel, flat centre. */
export const FRAME_SIZE = 12;

const FRAME_RAMP: Readonly<
  Record<FrameKind, readonly [string, string, string, string]>
> = {
  steel: ["#101010", "#b4b8bc", "#3a3e42", "#6a6e72"],
  lit: ["#101010", "#ff9a70", "#6e1410", "#c8301c"],
  gold: ["#101010", "#fff4b0", "#8a5a10", "#e0b020"],
  bay: ["#101010", "#24272a", "#9a9ea2", "#16181a"],
};

/** A 12×12 UI frame tile; the steel one has corner rivets. */
export function frame(kind: FrameKind): Img {
  const img = new Img(12, 12);
  const [out, hi, lo, fill] = FRAME_RAMP[kind];
  img.rect(0, 0, 12, 12, fill);
  img.rect(1, 1, 10, 1, hi);
  img.rect(1, 1, 1, 10, hi);
  img.rect(1, 10, 10, 1, lo);
  img.rect(10, 1, 1, 10, lo);
  img.rect(0, 0, 12, 1, out);
  img.rect(0, 11, 12, 1, out);
  img.rect(0, 0, 1, 12, out);
  img.rect(11, 0, 1, 12, out);
  if (kind === "steel")
    for (const [a, b] of [
      [2, 2],
      [8, 2],
      [2, 8],
      [8, 8],
    ] as const) {
      img.px(a, b, "#e0e4e8");
      img.px(a + 1, b, "#8a8e92");
      img.px(a, b + 1, "#8a8e92");
      img.px(a + 1, b + 1, "#2a2e32");
    }
  return img;
}

/** A 16×16 tileable brushed-steel panel. */
export function steelTile(): Img {
  const img = new Img(16, 16);
  steelFill(img, { x: 0, y: 0, width: 16, height: 16 }, 8);
  return img;
}
