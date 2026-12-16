/** Ground, plateaus, rivers, bridges, rocks, craters, scorch marks and trees. */
import { Img, SHADOW, type Rgba } from "./image.js";
import { hash, vnoise } from "./noise.js";
import type { Biome, Ramp5 } from "./palette.js";

export interface Surface {
  readonly img: Img;
  readonly biome: Biome;
  readonly seed: number;
}

function soil({ biome: B, seed: s }: Surface, x: number, y: number) {
  const n =
    vnoise(x, y, 26, s) * 0.55 +
    vnoise(x, y, 8, s + 7) * 0.3 +
    hash(x, y, s + 3) * 0.15;
  return B.base[n < 0.4 ? 0 : n < 0.52 ? 1 : n < 0.63 ? 2 : 3];
}

function scatter({ img, biome: B, seed: s }: Surface, x: number, y: number) {
  const r = hash(x, y, s + 11);
  if (r < 0.009) {
    img.px(x, y, B.peb);
    img.px(x - 1, y - 1, B.pebHi);
  } else if (B.speck && r < B.speck.chance) {
    img.px(x, y, B.speck.colour);
    if (B.speck.above) img.px(x, y - 1, B.speck.above);
  }
}

/** The art tables store each weathered stamp as a centre and two radii. */
type Stamp = readonly [cx: number, cy: number, rx: number, ry: number];

/** Fill the image before adding raised pebbles so later rows never bury their highlights. */
export function terrain(surface: Surface): void {
  const { img } = surface;
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) img.px(x, y, soil(surface, x, y));
  for (let y = 0; y < img.h; y++)
    for (let x = 0; x < img.w; x++) scatter(surface, x, y);
}

function rockShade(ramp: Ramp5, distance: number, light: number) {
  if (distance > 0.86) return ramp[0];
  if (light > 0.75) return ramp[4];
  if (light > 0.28) return ramp[3];
  return light > -0.25 ? ramp[2] : ramp[1];
}

/** A lumpy shaded boulder or treetop lit from the top left. */
export function blob(
  img: Img,
  [cx, cy, rx, ry]: Stamp,
  ramp: Ramp5,
  s: number,
  rough = 0.35,
): void {
  img.ell(cx + rx * 0.35 + 1, cy + ry * 0.45 + 1, rx, ry * 0.9, SHADOW);
  for (let y = -Math.ceil(ry) - 2; y <= ry + 2; y++)
    for (let x = -Math.ceil(rx) - 2; x <= rx + 2; x++) {
      const nx = x / rx;
      const ny = y / ry;
      const d =
        Math.hypot(nx, ny) + (vnoise(cx + x, cy + y, 3, s) - 0.5) * rough;
      if (d > 1) continue;
      const l =
        -(nx * 0.6 + ny * 0.85) + (hash(cx + x, cy + y, s) - 0.5) * 0.35;
      img.px(cx + x, cy + y, rockShade(ramp, d, l));
    }
}

const PIT_SHADOW: Rgba = [0, 0, 0, 110],
  PIT_LIGHT: Rgba = [0, 0, 0, 50];

export function crater(
  img: Img,
  biome: Biome,
  [cx, cy, rx, ry]: Stamp,
  s: number,
): void {
  const [dark, light] = biome.crater;
  for (let y = -ry - 1; y <= ry + 1; y++)
    for (let x = -rx - 1; x <= rx + 1; x++) {
      const nx = x / rx;
      const ny = y / ry;
      const d = Math.hypot(nx, ny) + (hash(cx + x, cy + y, s) - 0.5) * 0.2;
      if (d > 1.15) continue;
      const rim = ny > 0 ? light : dark;
      const pit = ny < 0 ? PIT_SHADOW : PIT_LIGHT;
      img.px(cx + x, cy + y, d > 0.85 ? rim : pit);
    }
}

export function scorch(img: Img, [cx, cy, rx, ry]: Stamp, s: number): void {
  const ash: [number, number, number, number] = [20, 14, 10, 0];
  for (let y = -ry; y <= ry; y++)
    for (let x = -rx; x <= rx; x++) {
      const d =
        Math.hypot(x / rx, y / ry) + (vnoise(cx + x, cy + y, 3, s) - 0.5) * 0.6;
      if (d < 1) {
        ash[3] = Math.round(150 * (1 - d));
        img.px(cx + x, cy + y, ash);
      }
    }
}

/** Dark flecks and horizontal bands shared by cliffs and plateaus. */
export function rockFace(
  { biome, seed: s }: Surface,
  x: number,
  y: number,
  row: number,
) {
  const rock = biome.rock;
  if (hash(x, y, s) < 0.06) return rock[0];
  const band = hash(x >> 1, row, s);
  return band < 0.35 ? rock[1] : band < 0.8 ? rock[2] : rock[3];
}

function cliffFace(surface: Surface, x: number, y: number, t: number) {
  const rock = surface.biome.rock;
  if (t === 0) return rock[3];
  if (t === 6) return rock[0];
  return rockFace(surface, x, y, 0);
}

interface Plateau extends Surface {
  side: "left" | "right";
  edgeX: number;
  baseY: number;
}

function edgeAt({ edgeX, seed }: Plateau, y: number) {
  return edgeX + (vnoise(0, y, 9, seed) - 0.5) * 16;
}

function onPlateau(edge: Plateau, x: number, y: number) {
  return edge.side === "left" ? x < edgeAt(edge, y) : x >= edgeAt(edge, y);
}

function onRim(edge: Plateau, x: number, y: number) {
  const xe = Math.round(edgeAt(edge, y));
  return edge.side === "left" ? x >= xe && x < xe + 3 : x < xe && x >= xe - 3;
}

function plateauPixel(edge: Plateau, x: number, y: number) {
  const { baseY, seed, side, img, biome: B } = edge;
  const top = baseY + (vnoise(x, 0, 11, seed + 1) - 0.5) * 10;
  const e = Math.round(top);
  const hin = onPlateau(edge, x, Math.min(y, e - 1));
  if (onPlateau(edge, x, y) && y < top) {
    img.px(x, y, B.lift);
    if (y === e - 1) img.px(x, y, B.rock[4]);
    return;
  }
  if (hin && y >= e && y < e + 10) {
    img.px(x, y, y < e + 7 ? cliffFace(edge, x, y, y - e) : SHADOW);
    return;
  }
  if (y < e + 7 && onRim(edge, x, y))
    img.px(x, y, side === "left" ? B.rock[1] : B.rock[2]);
}

/**
 * A raised plateau along the top of the image: everything left (or right) of a noisy vertical edge near `edgeX` and
 * above a noisy cliff near `baseY`, with a rock cliff face and shadow below it.
 */
export function plateau(edge: Plateau): void {
  for (let y = 0; y < edge.baseY + 20; y++)
    for (let x = 0; x < edge.img.w; x++) plateauPixel(edge, x, y);
}

/** Shared water highlights, before the decorative river's extra foam at the bank. */
export function waterColour(
  { biome: B, seed: s }: Surface,
  deep: boolean,
  x: number,
  y: number,
) {
  let c = deep ? B.water[0] : B.water[1];
  if ((x + y * 3) % 9 === 0 && hash(x, y, s) < 0.6) c = B.water[2];
  if ((x + y * 5) % 23 === 0) c = B.water[3];
  return c;
}

/** A river whose centre at row y is cxf(y), with banks and a shadow on its left. */
export function river(
  surface: Surface,
  cxf: (y: number) => number,
  width: number,
): void {
  const { img, biome: B, seed } = surface;
  const half = width / 2;
  for (let y = 0; y < img.h; y++) {
    const cx = cxf(y);
    for (let x = Math.floor(cx - half - 3); x <= cx + half + 3; x++) {
      const dx = Math.abs(x - cx);
      if (dx <= half) {
        const foam = dx > half - 1 && hash(x, y, seed + 1) < 0.5;
        img.px(
          x,
          y,
          foam ? B.water[3] : waterColour(surface, dx < half / 2, x, y),
        );
      } else if (dx <= half + 2) img.px(x, y, B.bank);
      else if (x < cx && dx <= half + 3) img.px(x, y, SHADOW);
    }
  }
}

function plank(i: number, j: number) {
  if (i % 4 === 3) return "#3a2410";
  if (j === 0) return "#b88a58";
  return i % 2 ? "#7a5030" : "#8a6038";
}

/** A plank bridge with posts. */
export function bridge(
  img: Img,
  { x, y, w, h }: { x: number; y: number; w: number; h: number },
): void {
  img.rect(x + 2, y + h, w, 3, SHADOW);
  for (let i = 0; i < w; i++)
    for (let j = 0; j < h; j++) img.px(x + i, y + j, plank(i, j));
  img.rect(x, y - 1, w, 1, "#2a1a0a");
  img.rect(x, y + h, w, 1, "#2a1a0a");
  for (let i = 0; i < w; i += 6) {
    img.rect(x + i, y - 3, 2, 3, "#2a1a0a");
    img.px(x + i, y - 3, "#a07040");
  }
}

export function tree(
  img: Img,
  cx: number,
  cy: number,
  r: number,
  s: number,
): void {
  img.rect(cx, cy + r - 1, 2, 3, "#3a2a14");
  blob(
    img,
    [cx, cy, r, r * 0.85],
    ["#0e200a", "#1a3a14", "#2c5a1e", "#4a8030", "#7ab04a"],
    s,
    0.5,
  );
}
