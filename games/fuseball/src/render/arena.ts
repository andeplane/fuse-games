import type { WorldView } from "../engine/view.js";
import {
  VIEW_H,
  VIEW_W,
  isCircle,
  type Circle,
  type Goal,
  type MapDef,
} from "../engine/view-kit.js";
import {
  CLOUD,
  EDGE,
  EDGE_DIM,
  GRID,
  INK,
  NIGHT,
  SOLID,
  SOLID_DARK,
  TEAM,
  TEAM_LIGHT,
  hexA,
} from "./palette.js";
import { type Paint } from "./sprites.js";
import { drawGadgets } from "./gadgets.js";
import { WIRE_BACK, isWire, liquids, skulls, wireSolids } from "./wire.js";
import { solidCopies } from "./wrap.js";

const TAU = Math.PI * 2;
const GRID_SPACING = 40,
  SEAM_WIDTH = 14,
  DASH_SPACING = 12;
export function clipStage(
  g: Paint,
  map: MapDef,
  fit: { x: number; y: number; scale: number },
  options: { fullStage?: () => boolean },
) {
  const fullStage = fit.scale > 0 && options.fullStage?.(),
    gutterX = fullStage ? fit.x / fit.scale : 0,
    gutterY = fullStage ? fit.y / fit.scale : 0;
  g.beginPath();
  g.rect(-gutterX, -gutterY, VIEW_W + 2 * gutterX, VIEW_H + 2 * gutterY);
  g.clip();
  if (fullStage) {
    const surround = g.createLinearGradient(0, 0, 0, VIEW_H);
    surround.addColorStop(0, isWire(map) ? WIRE_BACK : NIGHT);
    surround.addColorStop(1, INK);
    g.fillStyle = surround;
    g.fillRect(-gutterX, -gutterY, VIEW_W + 2 * gutterX, VIEW_H + 2 * gutterY);
    g.fillStyle = hexA(GRID, 0.22);
    for (
      let x = -Math.floor(gutterX / GRID_SPACING) * GRID_SPACING;
      x < VIEW_W + gutterX;
      x += GRID_SPACING
    )
      g.fillRect(x, -gutterY, 1, VIEW_H + 2 * gutterY);
    for (
      let y = -Math.floor(gutterY / GRID_SPACING) * GRID_SPACING;
      y < VIEW_H + gutterY;
      y += GRID_SPACING
    )
      g.fillRect(-gutterX, y, VIEW_W + 2 * gutterX, 1);
  }
}

const seam = (
  g: Paint,
  [x0, y0]: [number, number],
  [x1, y1]: [number, number],
  w: number,
  h: number,
) => {
  const glow = g.createLinearGradient(x0, y0, x1, y1);
  glow.addColorStop(0, hexA(EDGE, 0.2));
  glow.addColorStop(1, hexA(EDGE, 0));
  g.fillStyle = glow;
  g.fillRect(Math.min(x0, x1), Math.min(y0, y1), w, h);
};
function backdrop(g: Paint, map: MapDef, now: number) {
  const W = map.w,
    H = map.h;
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, NIGHT);
  sky.addColorStop(1, INK);
  // An outline arena stands on plain black, with no grid.
  g.fillStyle = isWire(map) ? WIRE_BACK : sky;
  g.fillRect(0, 0, W, H);
  g.fillStyle = hexA(GRID, isWire(map) ? 0 : 0.7);
  for (let x = GRID_SPACING; x < W; x += GRID_SPACING) g.fillRect(x, 0, 1, H);
  for (let y = GRID_SPACING; y < H; y += GRID_SPACING) g.fillRect(0, y, W, 1);
  openEdges(g, map, now);
}
function openEdges(g: Paint, map: MapDef, now: number) {
  const { w: W, h: H } = map;
  // An open edge glows and its dashes drift outwards: what leaves here comes back on the far side.
  const drift = (now / 60) % DASH_SPACING;
  g.fillStyle = hexA(EDGE, 0.2);
  if (map.wrapX) {
    seam(g, [0, 0], [SEAM_WIDTH, 0], SEAM_WIDTH, H);
    seam(g, [W, 0], [W - SEAM_WIDTH, 0], SEAM_WIDTH, H);
    g.fillStyle = hexA(EDGE, 0.55);
    for (let y = -DASH_SPACING + drift; y < H; y += DASH_SPACING) {
      g.fillRect(0, y, 1, 5);
      g.fillRect(W - 1, H - y - 5, 1, 5);
    }
  }
  if (map.wrapY) {
    seam(g, [0, 0], [0, SEAM_WIDTH], W, SEAM_WIDTH);
    seam(g, [0, H], [0, H - SEAM_WIDTH], W, SEAM_WIDTH);
    g.fillStyle = hexA(EDGE, 0.55);
    for (let x = -DASH_SPACING + drift; x < W; x += DASH_SPACING) {
      g.fillRect(x, 0, 5, 1);
      g.fillRect(W - x - 5, H - 1, 5, 1);
    }
  }
}

function cloud(g: Paint, c: Circle, now: number, slow: boolean) {
  const lift = slow ? 1.9 : 1,
    body = g.createRadialGradient(c.x, c.y, c.r * 0.1, c.x, c.y, c.r);
  body.addColorStop(0, hexA(CLOUD, 0.2 * lift));
  body.addColorStop(0.75, hexA(CLOUD, 0.1 * lift));
  body.addColorStop(1, hexA(CLOUD, 0.03));
  g.fillStyle = body;
  g.beginPath();
  g.arc(c.x, c.y, c.r, 0, TAU);
  g.fill();
  // Seven lobes drifting round the middle make it smoke and not a disc.
  g.fillStyle = hexA(CLOUD, 0.055 * lift);
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * TAU + now / 4200 + Math.sin(now / 1900 + i),
      reach = c.r * (0.42 + 0.1 * Math.sin(now / 1300 + i * 2));
    g.beginPath();
    g.arc(
      c.x + Math.cos(angle) * reach,
      c.y + Math.sin(angle) * reach,
      c.r * (0.4 + 0.08 * Math.sin(now / 900 + i * 1.7)),
      0,
      TAU,
    );
    g.fill();
  }
  // The dotted rim is the zone's real edge.
  g.fillStyle = hexA(CLOUD, slow ? 0.9 : 0.4);
  const dots = Math.round(c.r * 0.7);
  for (let i = 0; i < dots; i++) {
    const angle = (i / dots) * TAU + now / 9000;
    g.fillRect(
      c.x + Math.cos(angle) * c.r - 0.5,
      c.y + Math.sin(angle) * c.r - 0.5,
      1,
      1,
    );
  }
}

const solids = (g: Paint, map: MapDef) => {
  const all = map.solids.flatMap((solid) => solidCopies(map, solid));
  // Outlines first and bodies over them, so two solids that touch read as one shape.
  for (const s of all) {
    g.fillStyle = EDGE_DIM;
    g.fillRect(s.x, s.y, s.w, s.h);
    g.fillStyle = EDGE;
    g.fillRect(s.x, s.y, s.w, 2);
  }
  for (const s of all) {
    g.fillStyle = SOLID;
    g.fillRect(s.x + 1, s.y + 2, s.w - 2, s.h - 3);
  }
  g.fillStyle = SOLID_DARK;
  for (const s of all) {
    // Rivets every eight pixels: pixel texture that says "wall" without a tile sheet.
    for (let y = s.y + 5; y < s.y + s.h - 3; y += 8)
      for (let x = s.x + 4; x < s.x + s.w - 3; x += 8) g.fillRect(x, y, 2, 2);
  }
};

function goal(g: Paint, shape: Goal, now: number, lit: boolean) {
  const color = TEAM[shape.team],
    pulse = 0.5 + 0.5 * Math.sin(now / 320 + shape.team * 2),
    boost = lit ? 1.6 : 1;

  if (isCircle(shape)) return ring(g, shape, now, { color, boost, pulse });
  const { x, y, w, h } = shape;
  g.fillStyle = hexA(color, 0.1 * boost);
  g.fillRect(x - 3, y - 3, w + 6, h + 6);
  g.fillStyle = hexA(color, (0.2 + 0.1 * pulse) * boost);
  g.fillRect(x, y, w, h);
  // Bars of light run along it, towards the far end.
  g.fillStyle = hexA(TEAM_LIGHT[shape.team], 0.55);
  const run = (now / 45) % 10;
  if (h >= w)
    for (let at = y + run; at < y + h - 1; at += 10)
      g.fillRect(x + 2, at, w - 4, 2);
  else
    for (let at = x + run; at < x + w - 1; at += 10)
      g.fillRect(at, y + 2, 2, h - 4);
  g.fillStyle = color;
  g.fillRect(x, y, w, 1);
  g.fillRect(x, y + h - 1, w, 1);
  g.fillRect(x, y, 1, h);
  g.fillRect(x + w - 1, y, 1, h);
}

function ring(
  g: Paint,
  shape: Goal & Circle,
  now: number,
  { color, boost, pulse }: { color: string; boost: number; pulse: number },
) {
  const { x, y, r } = shape;
  const body = g.createRadialGradient(x, y, 1, x, y, r + 10);
  body.addColorStop(0, hexA(color, 0.5 * boost));
  body.addColorStop(0.6, hexA(color, 0.2 * boost));
  body.addColorStop(1, hexA(color, 0));
  g.fillStyle = body;
  g.beginPath();
  g.arc(x, y, r + 10, 0, TAU);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.stroke();
  // Four arcs turning inside the rim.
  g.strokeStyle = TEAM_LIGHT[shape.team];
  g.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) {
    const start = now / 500 + (i * TAU) / 4;
    g.beginPath();
    g.arc(x, y, r - 5 - pulse * 2, start, start + 0.8);
    g.stroke();
  }
  g.fillStyle = TEAM_LIGHT[shape.team];
  g.fillRect(x - 1.5, y - 1.5, 3, 3);
}
export function drawArena(
  g: Paint,
  map: MapDef,
  view: WorldView,
  nowMs: number,
) {
  backdrop(g, map, nowMs);
  for (const c of map.clouds) cloud(g, c, nowMs, view.slow);
  const scored = view.phase === "zap" || view.phase === "over";
  for (const shape of map.goals)
    goal(g, shape, nowMs, scored && view.lastScorer === shape.team);
  liquids(g, map, nowMs);
  if (isWire(map)) {
    wireSolids(g, map);
    skulls(g, map);
  } else solids(g, map);
  drawGadgets(g, map, view, nowMs);
}
