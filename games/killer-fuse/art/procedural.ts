/**
 * Killer Fuse's hand-pixelled tiles and effects (units and props are in `arcade.ts`). Each
 * function returns finished pixels on the shared palette; `scripts/killer-fuse-art.ts` lays them out into sheets.
 */
import { FROST, GOLD, ICE, LIME, WHITE, type Ramp } from "./assets.ts";
import { img, put, rect, type Img, type Rgb } from "./pixel.ts";
import { hash } from "./bitmap.ts";
export { TILES, tile } from "./tiles.ts";
// ---------------------------------------------------------------------------------------------------------------
// Primitives

type Center = readonly [x: number, y: number];
const disc = (m: Img, [cx, cy]: Center, r: number, c: Rgb) => {
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) put(m, x, y, c);
};

const ring = (m: Img, [cx, cy]: Center, r: number, c: Rgb, gapEvery = 0) => {
  const steps = Math.max(8, Math.round(r * 8));
  for (let i = 0; i < steps; i++) {
    if (gapEvery && Math.floor((i / steps) * gapEvery * 2) % 2) continue;
    const a = (i / steps) * Math.PI * 2;
    put(
      m,
      Math.round(cx + Math.cos(a) * r),
      Math.round(cy + Math.sin(a) * r),
      c,
    );
  }
};

/** A four-point sparkle of radius `r` (0 is a single pixel). */
const star = (m: Img, [cx, cy]: Center, r: number, c: Rgb, core: Rgb = c) => {
  for (let i = -r; i <= r; i++) {
    put(m, cx + i, cy, c);
    put(m, cx, cy + i, c);
  }
  put(m, cx, cy, core);
};

// ---------------------------------------------------------------------------------------------------------------
// Effects: each returns its frames, all the same size.

function drawArrival(m: Img, team: Ramp, i: number) {
  const half = [1, 3, 5, 4, 2, 1, 0][i] ?? 0;
  const top = [0, 0, 0, 0, 4, 10, 24][i] ?? 24;
  for (let y = top; y < 22; y++)
    for (let dx = -half; dx < half; dx++) {
      const edge = Math.min(dx + half, half - 1 - dx);
      // The column comes to a point at the top and is brightest up the middle.
      if (y - top < half - 1 - edge) continue;
      put(m, 7 + dx, y, edge === 0 ? team[2] : edge < 2 ? team[3] : WHITE);
    }
}
function drawGlints(m: Img, team: Ramp, i: number) {
  if (i <= 1) return;
  for (let k = 0; k < 4; k++) {
    const x = 2 + Math.floor(hash([k, 11]) * 10);
    const y = 19 - Math.floor((i - 1) * (2 + hash([k, 12]) * 2)) - k * 2;
    if (y < 1) continue;
    put(m, x, y, (i + k) % 2 ? WHITE : team[3]);
  }
}
/**
 * A unit arriving: a column of the team's light drops onto the spot, narrows and leaves rising glints. 14 by 24,
 * 7 frames; anchored at the feet, drawn over the unit.
 */
export const respawn = (team: Ramp): Img[] =>
  Array.from({ length: 7 }, (_, i) => {
    const m = img(14, 24);

    drawArrival(m, team, i);
    // The pool of light at the feet.
    const pool = [2, 4, 6, 6, 6, 5, 3][i] ?? 0;
    rect(m, 7 - pool, 22, pool * 2, 1, i < 5 ? team[3] : team[2]);
    rect(m, 7 - pool + 1, 23, pool * 2 - 2, 1, team[1]);

    drawGlints(m, team, i);
    return m;
  });

/** The puff of air under a flap. 12 by 6, 4 frames; place it under the wings. */
export const flapPuff = (): Img[] =>
  Array.from({ length: 4 }, (_, i) => {
    const m = img(12, 6);
    const c = [WHITE, WHITE, ICE, FROST][i] ?? FROST;
    for (const side of [-1, 1]) {
      // A curl of air under each wing, drifting out and down as it thins.
      const x = (dx: number) => (side < 0 ? 5 - dx : 6 + dx);
      const reach = 1 + i;
      put(m, x(reach), i, c);
      put(m, x(reach + 1), i + 1, c);
      if (i < 3) put(m, x(reach + 1), i + 2, c);
      if (i === 0) put(m, x(0), 1, WHITE);
    }
    return m;
  });

/**
 * Two blades meeting: a white glint that opens into a four-point star and throws yellow sparks. 15 by 15, 4 frames;
 * centred where the blades cross.
 */
export const clash = (): Img[] =>
  Array.from({ length: 4 }, (_, i) => {
    const m = img(15, 15);
    const c = 7;
    if (i > 0)
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.4;
        const d = 2.5 + i * 1.5;
        put(
          m,
          Math.round(c + Math.cos(a) * d),
          Math.round(c + Math.sin(a) * d),
          i < 3 ? GOLD[3] : GOLD[1],
        );
      }
    if (i < 3) star(m, [c, c], [1, 3, 2][i] ?? 1, i === 2 ? ICE : WHITE, WHITE);
    else put(m, c, c, ICE);
    return m;
  });

function drawPopRing(m: Img, center: Center, i: number) {
  if (i === 0) {
    disc(m, center, 2, WHITE);
    disc(m, center, 1, LIME[3]);
  } else {
    ring(m, center, 1.5 + i * 0.8, i < 3 ? LIME[2] : LIME[1], i > 2 ? 4 : 0);
    if (i < 3) ring(m, center, 0.6 + i * 0.7, LIME[3]);
  }
}
/** A berry banked in the hive: a lime ring popping outward. 11 by 11, 5 frames. */
export const berryPop = (): Img[] =>
  Array.from({ length: 5 }, (_, i) => {
    const m = img(11, 11);
    const c = 5;
    drawPopRing(m, [c, c], i);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const d = 1.5 + i * 0.9;
      put(
        m,
        Math.round(c + Math.cos(a) * d),
        Math.round(c + Math.sin(a) * d),
        i < 2 ? WHITE : LIME[3],
      );
    }
    return m;
  });
