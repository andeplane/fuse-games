import { getOffroadCourse, projectOffroad } from "../../game/offroad/course.js";
import type {
  OffroadTerrain,
  OffroadTerrainSample,
} from "../../game/offroad/terrain.js";
import type { Point, Track } from "../../game/sim/track.js";
import type { StadiumTheme } from "./theme.js";
import { coursePalette } from "./course-palette.js";
import {
  deckMaterial,
  type StadiumEdge,
  drawFuseRails,
  finishFuseMaterials,
  floodlitFacet,
  furnishStadium,
  markFuseTrack,
} from "./fuse-materials.js";

const CELL = 256;
const GRID = 44;
const HALF = CELL / 2;
const POINTS_PER_ROW = GRID * 2 + 1;
// Edge endpoints span 89 × 89 vertices, so each index fits in thirteen bits.
const EDGE_STRIDE = 1 << 13;
const WIDTH = 320;
const HEIGHT = 200;

// Each contact cell is four triangular planes meeting at its centre. Paint the back, sides,
// then front in increasing world Y, so a raised lip covers the ground immediately behind it.
const EDGES = [
  [
    [0, 0],
    [CELL, 0],
  ],
  [
    [0, CELL],
    [0, 0],
  ],
  [
    [CELL, 0],
    [CELL, CELL],
  ],
  [
    [CELL, CELL],
    [0, CELL],
  ],
] as const;

const DIRT = [
  "#66330c",
  "#81400d",
  "#9a4e0f",
  "#b26014",
  "#c97a22",
  "#da963e",
  "#e8af62",
];
const WATER = ["#142f7b", "#194cb2", "#376bd2", "#6197e5"];

function paintFacet(sample: OffroadTerrainSample): string {
  // The grade facing the light is bright even on a bank that the tyres cannot climb.
  const light = (sample.slopeX + sample.slopeY * 1.6) / 6;
  const palette = sample.kind === 2 ? WATER : DIRT;
  return palette[
    Math.max(
      0,
      Math.min(
        palette.length - 1,
        Math.round((palette.length - 1) / 2 - light),
      ),
    )
  ]!;
}

/** Find the driveable faces connected to the grid. Outer ground and enclosed infields also
 * contain flat contact planes; painting a kerb on their far side draws a second fictitious course. */
function raceway(terrain: OffroadTerrain, spawn: Point): Uint8Array {
  const passable = new Uint8Array(GRID * GRID * 4);
  const samples = [
    [128, 64],
    [64, 128],
    [192, 128],
    [128, 192],
  ] as const;
  for (let cell = 0; cell < GRID * GRID; cell++) {
    const x = (cell % GRID) * CELL,
      y = Math.floor(cell / GRID) * CELL;
    samples.forEach(([dx, dy], face) => {
      passable[cell * 4 + face] = terrain.sample(x + dx, y + dy)!.blocked
        ? 0
        : 1;
    });
  }
  const reachable = new Uint8Array(passable.length);
  const pending: number[] = [];
  const visit = (i: number) => {
    if (passable[i] && !reachable[i]) {
      reachable[i] = 1;
      pending.push(i);
    }
  };
  const cell = Math.floor(spawn.y / CELL) * GRID + Math.floor(spawn.x / CELL);
  for (let i = 0; i < 4; i++) visit(cell * 4 + i);
  while (pending.length) {
    const i = pending.pop()!,
      idx = i >>> 2,
      face = i & 3;
    if (face === 0 || face === 3) {
      visit(idx * 4 + 1);
      visit(idx * 4 + 2);
      visit(face === 0 ? i - GRID * 4 + 3 : i + GRID * 4 - 3);
    } else {
      visit(idx * 4);
      visit(idx * 4 + 3);
      if (face === 1 && idx % GRID > 0) visit(i - 3);
      if (face === 2 && idx % GRID < GRID - 1) visit(i + 3);
    }
  }
  return reachable;
}

type Surface = {
  pixel: CanvasRenderingContext2D;
  terrain: OffroadTerrain;
  project: (x: number, y: number, height: number) => Point;
  palette: ReturnType<typeof coursePalette>;
  footprint: Path2D | undefined;
  deck: CanvasPattern | string;
  fuse: boolean;
  reachable: Uint8Array;
};
function railBoundary() {
  // A hard collision plane can be arbitrarily steep (some vertical faces span forty
  // screen pixels). Only its landward edge is visible above the dirt as a low barrier.
  const edges = new Map<number, StadiumEdge>();
  function outsideEdge([ax, ay, a]: End, [bx, by, b]: End) {
    const first = (ay / HALF) * POINTS_PER_ROW + ax / HALF;
    const second = (by / HALF) * POINTS_PER_ROW + bx / HALF;
    const key = Math.min(first, second) * EDGE_STRIDE + Math.max(first, second);
    if (!edges.delete(key))
      edges.set(key, {
        a,
        b,
        stripe: Math.floor((ax + bx + ay + by) / (2 * CELL)) % 3 !== 0,
      });
  }
  return { edges, outsideEdge };
}
type End = readonly [x: number, y: number, screen: Point];
interface TerrainCell {
  x: number;
  y: number;
  center: OffroadTerrainSample;
  mid: Point;
  start: number;
}
type Boundary = ReturnType<typeof railBoundary>;
function triangle(path: CanvasPath, mid: Point, p: Point, q: Point): void {
  path.moveTo(mid.x, mid.y);
  path.lineTo(p.x, p.y);
  path.lineTo(q.x, q.y);
  path.closePath();
}
function drawFacet(
  {
    pixel,
    terrain,
    project,
    palette,
    footprint,
    deck,
    fuse,
    reachable,
  }: Surface,
  { outsideEdge }: Boundary,
  { x, y, center, mid, start }: TerrainCell,
  face: number,
): void {
  const [a, b] = EDGES[face]!;
  const sample = terrain.sample(
    x + (a[0] + b[0] + CELL) / 4,
    y + (a[1] + b[1] + CELL) / 4,
  )!;
  if (sample.blocked) return;
  const corner = ([dx, dy]: readonly [number, number]) =>
    project(
      x + dx,
      y + dy,
      center.height + (dx - HALF) * sample.slopeX + (dy - HALF) * sample.slopeY,
    );
  const p = corner(a);
  const q = corner(b);
  const onCourse = !!reachable[start + face];

  if (onCourse) {
    if (footprint) triangle(footprint, mid, p, q);
    const first: End = [x + a[0], y + a[1], p],
      second: End = [x + b[0], y + b[1], q],
      origin: End = [x + HALF, y + HALF, mid];
    outsideEdge(first, second);
    outsideEdge(origin, first);
    outsideEdge(origin, second);
  }
  pixel.fillStyle = pixel.strokeStyle = fuse
    ? onCourse || sample.kind === 2
      ? floodlitFacet(sample, palette)
      : deck
    : paintFacet(sample);
  pixel.beginPath();
  triangle(pixel, mid, p, q);
  pixel.stroke();
  pixel.fill();
}
function drawFacets(surface: Surface) {
  const boundary = railBoundary();
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      const x = col * CELL,
        y = row * CELL;
      const center = surface.terrain.sample(x + HALF, y + HALF)!;
      const mid = surface.project(x + HALF, y + HALF, center.height);
      const cell = {
        x,
        y,
        center,
        mid,
        start: (row * GRID + col) * EDGES.length,
      };
      for (const face of EDGES.keys()) drawFacet(surface, boundary, cell, face);
    }
  }
  return boundary.edges;
}
function classicDirt(
  pixel: CanvasRenderingContext2D,
  edges: Map<number, StadiumEdge>,
): void {
  // A sparse one-pixel dither gives flat dirt a surface without obscuring the shading on jumps.
  const dirt = pixel.getImageData(0, 0, WIDTH, HEIGHT);
  let noise = 417;
  for (let i = 0; i < dirt.data.length; i += 4) {
    noise = (Math.imul(noise, 1664525) + 1013904223) >>> 0;
    const grain = noise >>> 28;
    if (grain > 2) continue;
    const delta = grain === 0 ? 18 : -15;
    dirt.data[i] = dirt.data[i]! + delta;
    dirt.data[i + 1] = dirt.data[i + 1]! + delta;
    dirt.data[i + 2] = dirt.data[i + 2]! + delta / 2;
  }
  pixel.putImageData(dirt, 0, 0);
  pixel.lineCap = "round";
  for (const offset of [0, -2]) {
    for (const line of edges.values()) {
      pixel.strokeStyle =
        offset === 0 ? "#602508" : line.stripe ? "#c93715" : "#f5d8aa";
      pixel.lineWidth = offset === 0 ? 2.8 : 2;
      pixel.beginPath();
      pixel.moveTo(line.a.x, line.a.y + offset);
      pixel.lineTo(line.b.x, line.b.y + offset);
      pixel.stroke();
    }
  }
}
function finishLine(
  pixel: CanvasRenderingContext2D,
  track: Track,
  { scaleX, scaleY, fuse }: { scaleX: number; scaleY: number; fuse: boolean },
): void {
  const finish = track.checkpoints.at(-1)!;
  const dx = (finish.b.x - finish.a.x) * scaleX;
  const dy = (finish.b.y - finish.a.y) * scaleY;
  const length = Math.hypot(dx, dy);
  pixel.save();
  pixel.translate(finish.a.x * scaleX, finish.a.y * scaleY);
  pixel.rotate(Math.atan2(dy, dx));
  if (fuse) {
    pixel.fillStyle = "#192134";
    pixel.fillRect(-1, -3, length + 2, 6);
    pixel.fillStyle = "#ffe76a";
    pixel.fillRect(-1, -3, length + 2, 0.6);
    pixel.fillRect(-1, 2.4, length + 2, 0.6);
  }
  for (let d = 0; d < length; d += 2) {
    for (let row = 0; row < 2; row++) {
      pixel.fillStyle = (d / 2 + row) % 2 ? "#f9ecd2" : "#282025";
      pixel.fillRect(d, row * 2 - 2, Math.min(2, length - d), 2);
    }
  }
  pixel.restore();
}

/** Draw the course from its measured contact planes. The artwork, light and grit are native to Fuse. */
export function paintOffroadGround(
  ctx: CanvasRenderingContext2D,
  track: Track,
  terrain: OffroadTerrain,
  theme: StadiumTheme = "classic",
): void {
  const fuse = theme === "fuse";
  const resolution = fuse ? 3 : 1;
  const canvas = ctx.canvas.ownerDocument.createElement("canvas");
  canvas.width = WIDTH * resolution;
  canvas.height = HEIGHT * resolution;
  const pixel = canvas.getContext("2d");
  if (!pixel) return;
  pixel.scale(resolution, resolution);
  const palette = coursePalette(track.name);
  const deck = fuse ? deckMaterial(pixel, palette) : "#82430e";
  const footprint = fuse ? new Path2D() : undefined;
  const scaleX = WIDTH / ctx.canvas.width;
  const scaleY = HEIGHT / ctx.canvas.height;
  const project = (x: number, y: number, height: number): Point => {
    const point = projectOffroad(track.name, x, y, height);
    return { x: point.x * scaleX, y: point.y * scaleY };
  };
  pixel.fillStyle = deck;
  pixel.fillRect(0, 0, WIDTH, HEIGHT);
  pixel.lineWidth = 0.7;
  const reachable = raceway(terrain, getOffroadCourse(track.name).spawns[0]!);
  const edges = drawFacets({
    pixel,
    terrain,
    project,
    palette,
    footprint,
    deck,
    fuse,
    reachable,
  });
  if (footprint) {
    furnishStadium(pixel, footprint, palette);
    markFuseTrack(pixel, footprint, track, scaleX, scaleY, palette);
    finishFuseMaterials(pixel);
    drawFuseRails(pixel, [...edges.values()], palette);
  } else {
    classicDirt(pixel, edges);
  }
  finishLine(pixel, track, { scaleX, scaleY, fuse });
  ctx.imageSmoothingEnabled = fuse;
  ctx.drawImage(canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
}
