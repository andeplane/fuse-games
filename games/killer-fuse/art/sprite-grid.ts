import { alpha, img, put, dist, rgbAt, type Img, type Rgb } from "./bitmap.ts";
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function cellMap(m: Img, gap: number) {
  const cell = Math.max(2, Math.floor(gap / 2));
  const gw = Math.ceil(m.w / cell);
  const gh = Math.ceil(m.h / cell);
  const occupied = new Uint8Array(gw * gh);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++)
      if (alpha(m, x, y))
        occupied[Math.floor(y / cell) * gw + Math.floor(x / cell)] = 1;

  return { cell, gw, gh, occupied };
}

type CellMap = ReturnType<typeof cellMap>;

// Clearing each queued cell prevents double counting even when multiple neighbours touch it.
function connect(
  { occupied, gw, gh }: CellMap,
  [cx, cy]: Point,
  stack: number[],
) {
  for (let y = Math.max(0, cy - 2); y <= Math.min(gh - 1, cy + 2); y++) {
    for (let x = Math.max(0, cx - 2); x <= Math.min(gw - 1, cx + 2); x++) {
      const next = y * gw + x;
      if (!occupied[next]) continue;
      occupied[next] = 0;
      stack.push(next);
    }
  }
}

function readSprite(map: CellMap, start: number) {
  const { gw, gh, occupied, cell } = map;
  const stack = [start];
  occupied[start] = 0;
  let x0 = gw;
  let y0 = gh;
  let x1 = 0;
  let y1 = 0;
  let area = 0;
  while (stack.length) {
    const i = stack.pop() ?? 0;
    const cx = i % gw;
    const cy = Math.floor(i / gw);
    area++;
    x0 = Math.min(x0, cx);
    x1 = Math.max(x1, cx);
    y0 = Math.min(y0, cy);
    y1 = Math.max(y1, cy);
    // Two cells apart still connects: that is what makes `gap` a merge distance.

    connect(map, [cx, cy], stack);
  }
  return {
    x: x0 * cell,
    y: y0 * cell,
    w: (x1 - x0 + 1) * cell,
    h: (y1 - y0 + 1) * cell,
    area: area * cell * cell,
  };
}

function readingOrder(kept: Box[]): Box[] {
  // Reading order: rows are groups whose vertical centres fall within half a sprite of each other.
  kept.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
  const rows: (typeof kept)[] = [];
  for (const b of kept) {
    const row = rows[rows.length - 1];
    const first = row?.[0];
    if (
      row &&
      first &&
      Math.abs(first.y + first.h / 2 - (b.y + b.h / 2)) <
        Math.max(first.h, b.h) * 0.5
    )
      row.push(b);
    else rows.push([b]);
  }
  return rows
    .flatMap((row) => row.sort((a, b) => a.x - b.x))
    .map(({ x, y, w, h }) => ({ x, y, w, h }));
}
/**
 * Bounding boxes of the separate drawings on a keyed sheet, in reading order. Blobs closer than `gap` pixels are
 * one drawing (a detached antenna tip or spark belongs to its sprite); blobs under `minArea` pixels are noise.
 */
export const findSprites = (m: Img, gap: number, minArea: number): Box[] => {
  const map = cellMap(m, gap);
  const boxes: Box[] = [];
  for (let start = 0; start < map.occupied.length; start++) {
    if (!map.occupied[start]) continue;
    const sprite = readSprite(map, start);
    if (sprite.area >= minArea) boxes.push(sprite);
  }
  return readingOrder(boxes);
};

const colourStep = (m: Img, [x0, y0]: Point, [x1, y1]: Point) => {
  const a0 = alpha(m, x0, y0) >= 128;
  const a1 = alpha(m, x1, y1) >= 128;
  if (a0 !== a1) return 1;
  if (!a0) return 0;
  return dist(rgbAt(m, x0, y0), rgbAt(m, x1, y1)) > 3000 ? 1 : 0;
};

type Point = readonly [x: number, y: number];

function columnEdges(m: Img, box: Box, vertical: boolean) {
  const profile = new Float64Array(vertical ? box.w : box.h);
  for (let y = 0; y < box.h; y++)
    for (let x = 0; x < box.w; x++) {
      const i = vertical ? x : y;
      if (!i) continue;
      const u = box.x + x,
        v = box.y + y;
      const before: Point = vertical ? [u - 1, v] : [u, v - 1];
      profile[i] = (profile[i] ?? 0) + colourStep(m, before, [u, v]);
    }
  return profile;
}
const gridScore = (profile: Float64Array, pitch: number, phase: number) => {
  let total = 0;
  let on = 0;
  for (let i = 0; i < profile.length; i++) total += profile[i] ?? 0;
  if (!total) return 0;
  for (let line = phase; line < profile.length; line += pitch) {
    const i = Math.round(line);
    on += (profile[i - 1] ?? 0) + (profile[i] ?? 0) + (profile[i + 1] ?? 0);
  }
  // Share of the edges that sit on grid lines, less the share a random profile would put there.
  return on / total - Math.min(1, 3 / pitch);
};

export interface Grid {
  pitch: number;
  phaseX: number;
  phaseY: number;
  score: number;
}

function bestPhase(profile: Float64Array, pitch: number) {
  let best = { phase: 0, score: -Infinity };
  for (let phase = 0; phase < pitch; phase += 0.5) {
    const score = gridScore(profile, pitch, phase);
    if (score > best.score) best = { phase, score };
  }
  return best;
}

/**
 * The art-pixel grid of the drawing inside `box`: image models draw "pixels" as soft squares of some arbitrary
 * size, so the pitch and phase are measured from where the colour steps line up rather than assumed.
 */
export const findGrid = (
  m: Img,
  box: Box,
  minPitch: number,
  maxPitch: number,
): Grid => {
  const px = columnEdges(m, box, true),
    py = columnEdges(m, box, false);
  let best: Grid = { pitch: minPitch, phaseX: 0, phaseY: 0, score: -Infinity };
  for (let pitch = minPitch; pitch <= maxPitch; pitch += 0.05) {
    const x = bestPhase(px, pitch),
      y = bestPhase(py, pitch);
    if (x.score + y.score > best.score)
      best = {
        pitch,
        phaseX: x.phase,
        phaseY: y.phase,
        score: x.score + y.score,
      };
  }
  return best;
};

interface Centre {
  xa: number;
  xb: number;
  ya: number;
  yb: number;
}

function sampleCell(
  m: Img,
  box: Box,
  { xa, xb, ya, yb }: Centre,
): Rgb | undefined {
  const buckets = new Map<
    number,
    { n: number; r: number; g: number; b: number }
  >();
  let opaque = 0;
  let total = 0;
  for (let y = ya; y < yb; y++)
    for (let x = xa; x < xb; x++) {
      total++;
      if (x < box.x || y < box.y || x >= box.x + box.w || y >= box.y + box.h)
        continue;
      if (alpha(m, x, y) < 128) continue;
      opaque++;
      const [r, g, b] = rgbAt(m, x, y);
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bucket = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      bucket.n++;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      buckets.set(key, bucket);
    }

  if (opaque * 2 <= total) return;
  let top = { n: 0, r: 0, g: 0, b: 0 };
  for (const bucket of buckets.values()) if (bucket.n > top.n) top = bucket;

  return [top.r / top.n, top.g / top.n, top.b / top.n];
}

function gridExtent(box: Box, grid: Grid) {
  const { pitch } = grid;
  const x0 = box.x + grid.phaseX - pitch * Math.ceil(grid.phaseX / pitch);
  const y0 = box.y + grid.phaseY - pitch * Math.ceil(grid.phaseY / pitch);
  const cols = Math.ceil((box.x + box.w - x0) / pitch);
  const rows = Math.ceil((box.y + box.h - y0) / pitch);
  return { x0, y0, cols, rows };
}

/**
 * Samples the drawing in `box` onto its art-pixel grid: each cell takes the most common colour of its centre,
 * and is opaque when most of the cell is.
 */
export const snap = (m: Img, box: Box, grid: Grid): Img => {
  const { pitch } = grid;
  const { x0, y0, cols, rows } = gridExtent(box, grid);
  const out = img(cols, rows);
  const inset = pitch * 0.22;
  for (let cy = 0; cy < rows; cy++)
    for (let cx = 0; cx < cols; cx++) {
      const xa = Math.round(x0 + cx * pitch + inset);
      const xb = Math.max(xa + 1, Math.round(x0 + (cx + 1) * pitch - inset));
      const ya = Math.round(y0 + cy * pitch + inset);
      const yb = Math.max(ya + 1, Math.round(y0 + (cy + 1) * pitch - inset));

      const colour = sampleCell(m, box, { xa, xb, ya, yb });
      if (colour) put(out, cx, cy, colour);
    }
  return out;
};
