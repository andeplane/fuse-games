import {
  CREAM,
  INK,
  WHITE,
  type UnitSheet,
} from "../../../games/killer-fuse/art/assets.ts";
import {
  alpha,
  blit,
  crop,
  despeckle,
  img,
  put,
  rgbAt,
  scaleUp,
  trim,
  type Img,
  type Rgb,
} from "../../../games/killer-fuse/art/pixel.ts";
import { ART, read } from "./io.js";
import { GREEN, same, isGreen } from "./colors.js";

/** The drawings of an `art/raw` strip. */
const readStrip = (id: string, count: number): Img[] => {
  const strip = read(`${ART}raw/${id}.png`);
  const cw = strip.w / count;
  return Array.from({ length: count }, (_, i) =>
    trim(crop(strip, i * cw, 0, cw, strip.h)),
  );
};

type Vote = { n: number; c: Rgb };
type Offset = { ox: number; oy: number };
function blockVotes(
  m: Img,
  k: number,
  x: number,
  y: number,
  { ox, oy }: Offset,
) {
  const votes = new Map<number, Vote>();
  let drawn = 0;
  for (let j = 0; j < k; j++)
    for (let i = 0; i < k; i++) {
      const sx = x * k + i - ox;
      const sy = y * k + j - oy;
      if (!alpha(m, sx, sy)) continue;
      drawn++;
      const c = rgbAt(m, sx, sy);
      const key = (c[0] << 16) | (c[1] << 8) | c[2];
      const vote = votes.get(key) ?? { n: 0, c };
      // Ink (pupils, stripes) is the detail that reads at this size; let it win ties.
      vote.n += same(c, INK) ? 1.01 : 1;
      votes.set(key, vote);
    }

  return { drawn, votes };
}
function dominantColor(votes: Map<number, Vote>, solid: boolean) {
  let top: Vote | undefined;
  for (const vote of votes.values()) if (!top || vote.n > top.n) top = vote;
  // A pupil smaller than a block would vanish into the face around it; a face without an eye is not a
  // character, so any ink inside a block that is otherwise face wins it.
  const ink = [...votes.values()].find((vote) => same(vote.c, INK));
  const face = [...votes.values()].every(
    (vote) => same(vote.c, INK) || same(vote.c, WHITE) || same(vote.c, CREAM),
  );
  if (ink && face && votes.size > 1 && solid) top = ink;

  return top;
}
function reduceAt(m: Img, k: number, offset: Offset) {
  const { ox, oy } = offset;
  const w = Math.ceil((m.w + ox) / k);
  const h = Math.ceil((m.h + oy) / k);
  const out = img(w, h);
  let score = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const { drawn, votes } = blockVotes(m, k, x, y, offset);
      const top = dominantColor(votes, drawn === k * k);
      const empty = k * k - drawn;
      score += Math.max(top?.n ?? 0, empty) / (k * k);
      if (top && drawn * 2 >= k * k) put(out, x, y, top.c);
    }
  // Normalise by area: the alignments differ by up to one row and column of blocks.
  const norm = score / (w * h);
  return { out, norm };
}
/**
 * Reduces pixel art by a whole factor `k`: each k-by-k block becomes one pixel of the block's most common colour,
 * and is kept when at least half of it is drawn, so thin limbs thicken rather than vanish. The block alignment
 * that leaves the blocks most uniform is used, which is the one that matches the drawing's own thick features.
 */
const reduce = (m: Img, k: number): Img => {
  if (k === 1) return m;
  let best: Img | undefined;
  let bestScore = -Infinity;
  for (let oy = 0; oy < k; oy++)
    for (let ox = 0; ox < k; ox++) {
      const { out, norm } = reduceAt(m, k, { ox, oy });
      if (norm > bestScore) {
        bestScore = norm;
        best = out;
      }
    }
  return trim(best ?? m);
};

/**
 * Removes single-pixel shading noise from the team colour: a team pixel none of whose four neighbours shares its
 * shade takes the shade most of them have. Halving a shaded drawing leaves such specks; flat areas read better.
 */
const smooth = (m: Img): Img => {
  const out = img(m.w, m.h);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      if (!alpha(m, x, y)) continue;
      const c = rgbAt(m, x, y);
      put(out, x, y, c);
      if (!isGreen(c)) continue;
      const around = (
        [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1],
        ] as const
      )
        .filter(([nx, ny]) => alpha(m, nx, ny))
        .map(([nx, ny]) => rgbAt(m, nx, ny))
        .filter(isGreen);
      if (around.some((n) => same(n, c))) continue;
      const counts = GREEN.map((g) => around.filter((n) => same(n, g)).length);
      const most = Math.max(...counts);
      if (most >= 2) put(out, x, y, GREEN[counts.indexOf(most)] ?? c);
    }
  return out;
};

/** Centre of the pixels `core` accepts: a unit's body (ignoring wings and weapons), the snail's shell. */
export const centreOf = (m: Img, core: (c: Rgb) => boolean) => {
  let sx = 0;
  let sy = 0;
  let n = 0;
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      if (!alpha(m, x, y) || !core(rgbAt(m, x, y))) continue;
      sx += x;
      sy += y;
      n++;
    }
  return n ? { x: sx / n, y: sy / n } : { x: m.w / 2, y: m.h / 2 };
};

type Face = { left: number; right: number; top: number; bottom: number };
type FaceTest = (x: number, y: number) => boolean;
function faceBounds(m: Img, isFace: FaceTest): Face {
  let left = m.w;
  let right = -1;
  let top = m.h;
  let bottom = -1;
  for (let y = 0; y < Math.ceil(m.h * 0.7); y++)
    for (let x = 0; x < m.w; x++) {
      // Wings and swords are white too; a face has cream in it.
      if (isFace(x, y) && same(rgbAt(m, x, y), CREAM)) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
  return { left, right, top, bottom };
}
function hasEye(m: Img, { left, right, top, bottom }: Face): boolean {
  let eyes = 0;
  for (let y = top - 1; y <= bottom + 1; y++)
    for (let x = left - 1; x <= right + 2; x++)
      if (alpha(m, x, y) && same(rgbAt(m, x, y), INK)) eyes++;
  return eyes > 0;
}
function insetEye(
  m: Img,
  out: Img,
  isFace: FaceTest,
  { left, right, top, bottom }: Face,
) {
  // A pupil on the very edge of the head disappears into the outline: pull it one pixel into the face.
  for (let y = top - 1; y <= bottom + 1; y++)
    for (let x = left; x <= right + 2; x++)
      if (
        alpha(m, x, y) &&
        same(rgbAt(m, x, y), INK) &&
        !alpha(m, x + 1, y) &&
        isFace(x - 1, y)
      ) {
        put(out, x, y, WHITE);
        put(out, x - 1, y, INK);
      }
  return out;
}
/**
 * Gives a face its pupil back when the reduction lost it: every frame of a character must look at you the same
 * way, or the eye flickers as it animates. The pupil goes on the leading edge of the face, where the others are.
 */
const withEye = (m: Img): Img => {
  const isFace = (x: number, y: number) =>
    alpha(m, x, y) > 0 &&
    (same(rgbAt(m, x, y), CREAM) || same(rgbAt(m, x, y), WHITE));
  const face = faceBounds(m, isFace);
  const { right, top, bottom } = face;
  if (right < 0) return m;
  const found = hasEye(m, face);
  const out = img(m.w, m.h);
  blit(out, m, 0, 0);
  if (found) return insetEye(m, out, isFace, face);
  const x = isFace(right + 1, top + 1) ? right + 1 : right;
  const y = Math.min(bottom - 1, top + 1);
  put(out, x, y, INK);
  if (y + 1 < bottom) put(out, x, y + 1, INK);
  return out;
};

/** The frames of a generated character, reduced and aligned in their cells, still in the neutral green. */
export const alignedFrames = (spec: UnitSheet, core: (c: Rgb) => boolean) => {
  const [cw, ch] = spec.cell;
  const sprites = readStrip(spec.from, spec.frames.length).map((s) =>
    withEye(
      smooth(
        despeckle(reduce(spec.grow ? scaleUp(s, spec.grow) : s, spec.reduce)),
      ),
    ),
  );
  const names = spec.frames;
  const refIndex = Math.max(
    0,
    names.findIndex((name) => spec.grounded.includes(name)),
  );
  const ref = sprites[refIndex] ?? img(1, 1);
  // How far above the soles the body centre sits when standing.
  const rise = ref.h - 1 - centreOf(ref, core).y;
  const footX = Math.floor(cw / 2);
  const footY = ch - 2;
  return sprites.map((sprite, i) => {
    const centre = centreOf(sprite, core);
    const grounded = spec.grounded.includes(names[i] ?? "");
    if (sprite.w > cw - 2 || sprite.h > ch - 2)
      throw new Error(
        `${spec.from}/${names[i]}: ${sprite.w}x${sprite.h} does not fit a ${cw}x${ch} cell`,
      );
    // A pose that reaches past the cell (a dive, a thrust sword) is nudged back inside it.
    const clamp = (v: number, size: number, limit: number) =>
      Math.max(1, Math.min(limit - 1 - size, v));
    const x = clamp(Math.round(footX - centre.x), sprite.w, cw);
    const y = grounded
      ? footY - (sprite.h - 1)
      : clamp(Math.round(footY - rise - centre.y), sprite.h, ch);
    const cell = img(cw, ch);
    blit(cell, sprite, x, y);
    return cell;
  });
};
