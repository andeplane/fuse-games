export interface Img {
  w: number;
  h: number;
  /** RGBA, row-major. Alpha is only ever 0 or 255 once an image has been through `snap`. */
  d: Uint8ClampedArray;
}

export type Rgb = readonly [number, number, number];

export const img = (w: number, h: number): Img => ({
  w,
  h,
  d: new Uint8ClampedArray(w * h * 4),
});

export const hex = (value: string): Rgb => {
  const n = parseInt(value.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export const toHex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;

/** Channel `c` of pixel (x, y); 0 outside the image. */
export const at = (m: Img, x: number, y: number, c: number) =>
  x < 0 || y < 0 || x >= m.w || y >= m.h
    ? 0
    : (m.d[(y * m.w + x) * 4 + c] ?? 0);

export const alpha = (m: Img, x: number, y: number) => at(m, x, y, 3);

export const rgbAt = (m: Img, x: number, y: number): Rgb => [
  at(m, x, y, 0),
  at(m, x, y, 1),
  at(m, x, y, 2),
];

export const put = (m: Img, x: number, y: number, c: Rgb, a = 255) => {
  if (x < 0 || y < 0 || x >= m.w || y >= m.h) return;
  const i = (y * m.w + x) * 4;
  m.d[i] = c[0];
  m.d[i + 1] = c[1];
  m.d[i + 2] = c[2];
  m.d[i + 3] = a;
};

export const clear = (m: Img, x: number, y: number) =>
  put(m, x, y, [0, 0, 0], 0);

export const fill = (m: Img, c: Rgb, a = 255) => {
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) put(m, x, y, c, a);
  return m;
};

export const rect = (
  m: Img,
  x: number,
  y: number,
  w: number,
  h: number,
  c: Rgb,
) => {
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) put(m, x + i, y + j, c);
};

export const copy = (m: Img): Img => ({ w: m.w, h: m.h, d: m.d.slice() });

export const crop = (
  m: Img,
  x: number,
  y: number,
  w: number,
  h: number,
): Img => {
  const out = img(w, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++)
      if (alpha(m, x + i, y + j))
        put(out, i, j, rgbAt(m, x + i, y + j), alpha(m, x + i, y + j));
  return out;
};

/** Draws `src` onto `dst` with its top left at (x, y); transparent source pixels leave `dst` alone. */
export const blit = (
  dst: Img,
  src: Img,
  x: number,
  y: number,
  flip = false,
) => {
  for (let j = 0; j < src.h; j++)
    for (let i = 0; i < src.w; i++) {
      const sx = flip ? src.w - 1 - i : i;
      if (alpha(src, sx, j) >= 128) put(dst, x + i, y + j, rgbAt(src, sx, j));
    }
};

/** Alpha-blends `src` over `dst` at `opacity`; for mock scenes and dim background layers only. */
export const blend = (
  dst: Img,
  src: Img,
  x: number,
  y: number,
  opacity = 1,
) => {
  for (let j = 0; j < src.h; j++)
    for (let i = 0; i < src.w; i++) {
      const a = (alpha(src, i, j) / 255) * opacity;
      if (a <= 0) continue;
      const s = rgbAt(src, i, j);
      const t = rgbAt(dst, x + i, y + j);
      put(dst, x + i, y + j, [
        Math.round(s[0] * a + t[0] * (1 - a)),
        Math.round(s[1] * a + t[1] * (1 - a)),
        Math.round(s[2] * a + t[2] * (1 - a)),
      ]);
    }
};

export const flipX = (m: Img): Img => {
  const out = img(m.w, m.h);
  blit(out, m, 0, 0, true);
  return out;
};

/** Integer nearest-neighbour upscale. */
export const scaleUp = (m: Img, k: number): Img => {
  const out = img(m.w * k, m.h * k);
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      const sx = Math.floor(x / k);
      const sy = Math.floor(y / k);
      put(out, x, y, rgbAt(m, sx, sy), alpha(m, sx, sy));
    }
  return out;
};

/** Bounding box of the opaque pixels, or undefined for an empty image. */
export const bounds = (m: Img) => {
  let x0 = m.w;
  let y0 = m.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++)
      if (alpha(m, x, y)) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  return x1 < 0 ? undefined : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
};

export const trim = (m: Img): Img => {
  const b = bounds(m);
  return b ? crop(m, b.x, b.y, b.w, b.h) : img(1, 1);
};

// ---------------------------------------------------------------------------------------------------------------
// Colour

export const hsl = ([r, g, b]: Rgb): [number, number, number] => {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const hue =
    max === R
      ? ((G - B) / d + 6) % 6
      : max === G
        ? (B - R) / d + 2
        : (R - G) / d + 4;
  return [hue * 60, s, l];
};

export const luma = ([r, g, b]: Rgb) =>
  (0.299 * r + 0.587 * g + 0.114 * b) / 255;

/** Perceptually weighted squared distance ("redmean"), good enough to pick a nearest palette entry. */
export const dist = (a: Rgb, b: Rgb) => {
  const rm = (a[0] + b[0]) / 2;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return (
    (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db
  );
};

export const nearest = (c: Rgb, palette: readonly Rgb[]): Rgb => {
  let best = palette[0] ?? c;
  let bestD = Infinity;
  for (const p of palette) {
    const d = dist(c, p);
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return best;
};

/** True for the chroma-key background the prompts ask for (flat magenta), with tolerance for the model's drift. */
export const isKey = (c: Rgb) => {
  const [h, s, l] = hsl(c);
  return h > 280 && h < 325 && s > 0.6 && l > 0.3 && l < 0.75 && c[1] < 110;
};

/** True for the neutral team-colour region the prompts ask for (pure green). */
export const isTeam = (c: Rgb) => {
  const [h, s, l] = hsl(c);
  return h > 80 && h < 165 && s > 0.45 && l > 0.08 && l < 0.92;
};

/** Makes every chroma-key pixel transparent and every other pixel opaque. */
export const keyOut = (m: Img, key: (c: Rgb) => boolean = isKey): Img => {
  const out = copy(m);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      if (key(rgbAt(m, x, y)) || alpha(m, x, y) < 128) clear(out, x, y);
      else put(out, x, y, rgbAt(m, x, y));
    }
  return out;
};

/** Maps every opaque pixel through `map`. */
export const recolour = (
  m: Img,
  map: (c: Rgb, x: number, y: number) => Rgb,
): Img => {
  const out = copy(m);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++)
      if (alpha(m, x, y)) put(out, x, y, map(rgbAt(m, x, y), x, y));
  return out;
};

function neighbours(
  m: Img,
  [x, y]: readonly [number, number],
  corners: boolean,
) {
  let n = 0;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      if (!corners && dx && dy) continue;
      if (alpha(m, x + dx, y + dy)) n++;
    }
  return n;
}

/** Removes opaque specks with fewer than `min` opaque neighbours in total (stray pixels left by snapping). */
export const despeckle = (m: Img, min = 2): Img => {
  const out = copy(m);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      if (!alpha(m, x, y)) continue;
      const n = neighbours(m, [x, y], true);
      if (n < min) clear(out, x, y);
    }
  return out;
};

/** Adds a one-pixel outline of colour `c` around the opaque shape; the image grows by one pixel on every side. */
export const outline = (m: Img, c: Rgb, corners = false): Img => {
  const out = img(m.w + 2, m.h + 2);
  for (let y = 0; y < out.h; y++)
    for (let x = 0; x < out.w; x++) {
      const sx = x - 1;
      const sy = y - 1;
      if (alpha(m, sx, sy)) {
        put(out, x, y, rgbAt(m, sx, sy));
        continue;
      }
      if (neighbours(m, [sx, sy], corners)) put(out, x, y, c);
    }
  return out;
};

/** Parses a hand-pixelled sprite: one character per pixel, looked up in `key`; `.` and space are transparent. */
export const fromRows = (
  rows: readonly string[],
  key: Record<string, Rgb>,
): Img => {
  const w = Math.max(...rows.map((row) => row.length));
  const out = img(w, rows.length);
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const c = key[ch];
      if (c) put(out, x, y, c);
    });
  });
  return out;
};

/** Deterministic noise in [0, 1) from two integers. */
export const hash = ([a, b]: readonly [number, number]) => {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
