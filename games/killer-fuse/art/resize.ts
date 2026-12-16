import { alpha, at, img, put, rgbAt, type Img, type Rgb } from "./bitmap.ts";

interface Footprint {
  x: number;
  y: number;
  fx: number;
  fy: number;
}
type Sample = (m: Img, footprint: Footprint) => Rgb | undefined;

function resize(m: Img, { w, h }: Pick<Img, "w" | "h">, sample: Sample) {
  const out = img(w, h);
  const fx = m.w / w;
  const fy = m.h / h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = sample(m, { x, y, fx, fy });
      if (c) put(out, x, y, c);
    }
  return out;
}

function voteForColour(
  m: Img,
  { x, y, fx, fy }: Footprint,
  weight: (c: Rgb) => number,
): Rgb | undefined {
  const votes = new Map<number, { v: number; c: Rgb }>();
  let clearVotes = 0;
  let solid = 0;
  for (let sy = Math.floor(y * fy); sy < Math.ceil((y + 1) * fy); sy++)
    for (let sx = Math.floor(x * fx); sx < Math.ceil((x + 1) * fx); sx++) {
      const overlap =
        (Math.min(sx + 1, (x + 1) * fx) - Math.max(sx, x * fx)) *
        (Math.min(sy + 1, (y + 1) * fy) - Math.max(sy, y * fy));
      if (overlap <= 0) continue;
      if (alpha(m, sx, sy) < 128) {
        clearVotes += overlap;
        continue;
      }
      solid += overlap;
      const c = rgbAt(m, sx, sy);
      const key = (c[0] << 16) | (c[1] << 8) | c[2];
      const vote = votes.get(key) ?? { v: 0, c };
      vote.v += overlap * weight(c);
      votes.set(key, vote);
    }

  if (solid < clearVotes) return;
  let top: { v: number; c: Rgb } | undefined;
  for (const vote of votes.values()) if (!top || vote.v > top.v) top = vote;

  return top?.c;
}

/**
 * Shrinks pixel art by a non-integer factor without blurring it: each output pixel takes the colour that covers
 * most of its footprint, where similar colours pool their votes and small bright or dark details (eyes, pupils,
 * crown points) get `detail` extra weight so they survive.
 */
export const shrink = (
  m: Img,
  w: number,
  h: number,
  weight: (c: Rgb) => number = () => 1,
): Img => {
  return resize(m, { w, h }, (source, footprint) =>
    voteForColour(source, footprint, weight),
  );
};

function sampleArea(m: Img, { x, y, fx, fy }: Footprint): Rgb | undefined {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  let total = 0;
  for (
    let sy = Math.floor(y * fy);
    sy < Math.max(Math.floor(y * fy) + 1, Math.floor((y + 1) * fy));
    sy++
  )
    for (
      let sx = Math.floor(x * fx);
      sx < Math.max(Math.floor(x * fx) + 1, Math.floor((x + 1) * fx));
      sx++
    ) {
      total++;
      if (alpha(m, sx, sy) < 128) continue;
      r += at(m, sx, sy, 0);
      g += at(m, sx, sy, 1);
      b += at(m, sx, sy, 2);
      n++;
    }

  if (n * 2 > total) return [r / n, g / n, b / n];
}

/**
 * Area-averaged downscale to exactly `w` by `h`, for dense art (backgrounds, the cover) that has no grid worth
 * measuring. A pixel is opaque when most of its footprint is; follow with `recolour` onto a palette to make the
 * averaged edges hard again.
 */
export const boxDown = (m: Img, w: number, h: number): Img => {
  return resize(m, { w, h }, sampleArea);
};
