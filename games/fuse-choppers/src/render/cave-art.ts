import { COL, COLUMNS, VIEW_H, VIEW_W, terrain } from "../engine/view-kit.js";
import type { Paint } from "./sprites.js";

/** A small repeatable hash for decoration: presentation only, so it need not be the engine's. */
export function noise(a: number, b = 0, c = 0): number {
  let h =
    Math.imul(a ^ 0x27d4eb2d, 0x165667b1) ^
    Math.imul(b + 0x9e3779b9, 0x85ebca6b);
  h =
    Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) ^
    Math.imul(c + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 13;
  return ((h >>> 0) % 10_000) / 10_000;
}
/** A cluster of glowing violet crystals growing from `(x, base)`, upward for `dir` −1, downward for 1. */
export function crystals(
  g: Paint,
  x: number,
  base: number,
  dir: 1 | -1,
  alpha = 1,
): void {
  g.save();
  g.globalAlpha = alpha;
  g.shadowColor = "#b25cff";
  g.shadowBlur = 10;
  for (const [dx, h, lean] of [
    [-7, 16, -0.35],
    [0, 26, 0.05],
    [8, 13, 0.4],
  ] as const) {
    const tipX = x + dx + lean * h,
      tipY = base + dir * h;
    const shine = g.createLinearGradient(x + dx, base, tipX, tipY);
    shine.addColorStop(0, "#5a1aa8");
    shine.addColorStop(1, "#e3a6ff");
    g.fillStyle = shine;
    g.beginPath();
    g.moveTo(x + dx - 4, base);
    g.lineTo(tipX - 1.5, tipY - dir * 4);
    g.lineTo(tipX, tipY);
    g.lineTo(tipX + 1.5, tipY - dir * 4);
    g.lineTo(x + dx + 4, base);
    g.closePath();
    g.fill();
  }
  g.restore();
}

interface RockEdge {
  g: Paint;
  edge: ArrayLike<number>;
  sign: number;
  c0: number;
  c1: number;
  at: (c: number) => number;
  gutterX: number;
  gutterY: number;
}
function rockFill({ g, edge, sign, c0, c1, at, gutterX, gutterY }: RockEdge) {
  const outside = sign < 0 ? -30 - gutterY : VIEW_H + 30 + gutterY;
  const left = gutterX ? Math.min(at(c0), -gutterX) : at(c0),
    right = gutterX ? Math.max(at(c1), VIEW_W + gutterX) : at(c1);
  g.beginPath();
  g.moveTo(left, outside);
  g.lineTo(left, edge[c0]!);
  for (let c = c0; c <= c1; c++) g.lineTo(at(c), edge[c]!);
  g.lineTo(right, edge[c1]!);
  g.lineTo(right, outside);
  g.closePath();
  const rock = g.createLinearGradient(
    0,
    sign < 0 ? 0 : VIEW_H,
    0,
    sign < 0 ? 240 : VIEW_H - 240,
  );
  rock.addColorStop(0, "#020309");
  rock.addColorStop(0.7, "#070a20");
  rock.addColorStop(1, "#0c1030");
  g.fillStyle = rock;
  g.fill();
}
function litBands({ g, edge, sign, c0, c1, at }: RockEdge) {
  // Bands of lit rock along the edge, clipped to the rock, so the cave's shape reads against the far wall.
  g.save();
  g.clip();
  g.beginPath();
  g.moveTo(at(c0), edge[c0]!);
  for (let c = c0 + 1; c <= c1; c++) g.lineTo(at(c), edge[c]!);
  g.lineJoin = "round";
  for (const [width, color] of [
    [52, "#0f1438"],
    [28, "#182057"],
    [12, "#25307a"],
  ] as const) {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  }
  // Facets just inside the edge give the rock its chipped, layered look.
  for (let c = c0; c < c1; c++) {
    const h = noise(c, sign, 7);
    if (h < 0.35) continue;
    const depth = 8 + h * 22,
      x = at(c);
    g.fillStyle = h > 0.8 ? "rgba(70,90,190,0.35)" : "rgba(3,4,16,0.55)";
    g.beginPath();
    g.moveTo(x + 3, edge[c]! + sign * 3);
    g.lineTo(x + COL * (0.3 + h * 0.4), edge[c]! + sign * depth);
    g.lineTo(x + COL - 3, edge[c + 1]! + sign * 3);
    g.closePath();
    g.fill();
  }
  g.restore();
}
function rimLight({ g, edge, c0, c1, at }: RockEdge) {
  // Rim light where the rock meets the open cave.
  g.beginPath();
  g.moveTo(at(c0), edge[c0]!);
  for (let c = c0 + 1; c <= c1; c++) g.lineTo(at(c), edge[c]!);
  g.lineJoin = "round";
  g.strokeStyle = "#1f2a6b";
  g.lineWidth = 7;
  g.stroke();
  g.save();
  g.shadowColor = "#4c6dff";
  g.shadowBlur = 10;
  g.strokeStyle = "#6f86ec";
  g.lineWidth = 2;
  g.stroke();
  g.restore();
}
/** The cave's rock for `seed`, from the camera's left edge to its right. */
export function drawCave(
  g: Paint,
  seed: number,
  camX: number,
  gutterX = 0,
  gutterY = 0,
): void {
  const { top, bottom } = terrain(seed),
    c0 = Math.max(0, Math.floor((camX - gutterX) / COL) - 1),
    c1 = Math.min(
      COLUMNS - 1,
      c0 + Math.ceil((VIEW_W + 2 * gutterX) / COL) + 3,
    ),
    at = (c: number) => c * COL - camX;
  for (const [edge, sign] of [
    [top, -1],
    [bottom, 1],
  ] as const) {
    const wall = { g, edge, sign, c0, c1, at, gutterX, gutterY };
    rockFill(wall);
    litBands(wall);
    rimLight(wall);
  }
  // Crystal clusters on the floor and a few under the ceiling.
  for (let c = c0; c <= c1; c++) {
    const h = noise(c, 41);
    if (h < 0.88) continue;
    const floor = noise(c, 42) < 0.7;
    crystals(g, at(c), floor ? bottom[c]! + 3 : top[c]! - 3, floor ? -1 : 1);
  }
}
