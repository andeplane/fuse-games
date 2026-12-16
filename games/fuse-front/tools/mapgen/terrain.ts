import type { Tile } from "../../src/engine/index.js";
import type { Template } from "./generate.js";
import { imageOf, type Rand } from "./placement.js";
const STEPS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
function westernGrid(t: Template, rand: Rand) {
  const { width: W, height: H } = t;
  const half = W / 2;
  const grid: string[] = new Array<string>(W * H).fill(".");
  const get = (x: number, y: number) =>
    x < 0 || y < 0 || x >= W || y >= H ? "#" : grid[y * W + x]!;
  const set = (x: number, y: number, c: string) => {
    if (x > 0 && y > 0 && x < half && y < H - 1) grid[y * W + x] = c;
  };
  const sides = t.players / 2;
  const forts = Array.from({ length: sides }, (_, k) => ({
    x: 5,
    y: Math.floor((H * (2 * k + 1)) / (2 * sides)),
  }));
  /** Ground kept open: around each fort and its home flag. */
  const reserved = (x: number, y: number) =>
    forts.some((f) => Math.abs(x - f.x - 3) <= 8 && Math.abs(y - f.y) <= 7);
  const blob = (cx: number, cy: number, rx: number, ry: number, c: string) => {
    for (let y = cy - ry - 1; y <= cy + ry + 1; y++)
      for (let x = cx - rx - 1; x <= cx + rx + 1; x++) {
        const d =
          ((x - cx) * (x - cx) * 100) / (rx * rx) +
          ((y - cy) * (y - cy) * 100) / (ry * ry);
        if (d <= 70 + rand.int(50) && !reserved(x, y)) set(x, y, c);
      }
  };
  const spot = (margin: number, low = margin, high = half - margin): Tile => ({
    x: rand.range(low, high),
    y: rand.range(margin, H - 1 - margin),
  });
  return { W, H, half, grid, get, set, forts, reserved, blob, spot, t, rand };
}

export type Ground = ReturnType<typeof westernGrid>;
interface Crossing {
  y: number;
  bridge: boolean;
}

function makeCrossings(river: NonNullable<Template["river"]>, H: number) {
  const crossings: Crossing[] = [];
  const count = river.bridges + river.fords;
  for (let i = 0; i < count; i++) {
    // Spread over the top half; the middle row's own pair collapses to one crossing.
    const y = Math.floor(((i + 1) * H) / (2 * count + 1));
    crossings.push({ y, bridge: i < river.bridges });
    // Its pair about the middle row, unless it is the middle crossing itself.
    if (H - 3 - y !== y)
      crossings.push({ y: H - 3 - y, bridge: i < river.bridges });
  }
  return crossings;
}

function cutCrossings(crossings: Crossing[], { set, get, half }: Ground) {
  for (const c of crossings)
    for (let y = c.y; y < c.y + 3; y++)
      for (let x = half - 8; x < half; x++)
        if (get(x, y) === "~" || get(x, y) === "^")
          set(x, y, c.bridge ? "=" : ".");
}

// The river: a band along the axis whose west bank wanders, crossed by bridges and fords in pairs about the middle.
function drawRiver(ground: Ground): Crossing[] {
  const { H, t, rand, half, set } = ground;
  if (!t.river) return [];
  let bank = rand.range(3, 5);
  const banks: number[] = [];
  for (let y = 0; y < H; y++) {
    bank = Math.max(
      2,
      Math.min(6, bank + rand.range(-1, 1) * (rand.int(3) === 0 ? 1 : 0)),
    );
    banks.push(bank);
    for (let x = half - bank; x < half; x++) set(x, y, "~");
  }
  const crossings = makeCrossings(t.river, H);
  for (let y = 1; y < H - 1; y++) {
    const near = crossings.some((c) => y >= c.y - 4 && y <= c.y + 7);
    if (!near && rand.int(4) !== 0) set(half - banks[y]! - 1, y, "^");
  }
  cutCrossings(crossings, ground);
  return crossings;
}

function drawLakesAndRocks({ t, spot, rand, blob }: Ground, riverEdge: number) {
  // Lakes and rock clusters.
  for (let i = 0; i < (t.lakes ?? 0); i++) {
    const at = spot(8, 14, riverEdge - 6);
    blob(at.x, at.y, rand.range(3, 6), rand.range(3, 5), "~");
  }
  for (let i = 0; i < (t.rocks ?? 0); i++) {
    const at = spot(3, 12, riverEdge - 1);
    blob(at.x, at.y, rand.range(1, 3), rand.range(1, 2), "#");
  }
}

// Plateaus: a ring of cliff with a ramp on two sides, a turret behind one.
function drawPlateaus(
  { t, spot, rand, reserved, set }: Ground,
  riverEdge: number,
) {
  const turrets: Tile[] = [];
  for (let i = 0; i < (t.plateaus ?? 0); i++) {
    const at = spot(12, 20, riverEdge - 10);
    const rx = rand.range(5, 8),
      ry = rand.range(4, 6);
    for (let y = at.y - ry; y <= at.y + ry; y++)
      for (let x = at.x - rx; x <= at.x + rx; x++) {
        const edge =
          y === at.y - ry ||
          y === at.y + ry ||
          x === at.x - rx ||
          x === at.x + rx;
        const ramp =
          (Math.abs(x - at.x) <= 1 && y !== at.y) ||
          (Math.abs(y - at.y) <= 1 && x !== at.x);
        if (!reserved(x, y)) set(x, y, edge && !ramp ? "^" : ".");
      }
    turrets.push({ x: at.x, y: at.y - ry + 2 });
  }
  return turrets;
}

function mirrorTerrain({ grid, t, W, H, half }: Ground) {
  // The border, and the east half as the image of the west.
  for (let x = 0; x < W; x++) [grid[x], grid[(H - 1) * W + x]] = ["#", "#"];
  for (let y = 0; y < H; y++) [grid[y * W], grid[y * W + W - 1]] = ["#", "#"];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < half; x++) {
      const to = imageOf(t, x, y);
      grid[to.y * W + to.x] = grid[y * W + x]!;
    }
}

const walk = (c: string) => c === "." || c === "=";

// Keep only the ground fort 0 can walk to (8 directions, no corner cutting); every fort must be on it.
function reachableGround({ W, H, get, forts }: Ground) {
  const reached = new Uint8Array(W * H);
  const start = forts[0]!.y * W + forts[0]!.x;
  const queue = [start];
  reached[start] = 1;
  while (queue.length > 0) {
    const at = queue.pop()!;
    const x = at % W,
      y = (at - x) / W;
    for (const [dx, dy] of STEPS) {
      const to = (y + dy) * W + x + dx;
      if (reached[to] || !walk(get(x + dx, y + dy))) continue;
      if (
        dx !== 0 &&
        dy !== 0 &&
        (!walk(get(x + dx, y)) || !walk(get(x, y + dy)))
      )
        continue;
      reached[to] = 1;
      queue.push(to);
    }
  }
  return reached;
}

function joinForts(ground: Ground) {
  const { W, H, grid, t, forts } = ground;
  const reached = reachableGround(ground);
  for (const f of forts) {
    const image = imageOf(t, f.x, f.y);
    if (!reached[f.y * W + f.x] || !reached[image.y * W + image.x])
      return false;
  }
  for (let at = 0; at < W * H; at++)
    if (!reached[at] && walk(grid[at]!)) grid[at] = "#";
  return true;
}

export function drawTerrain(t: Template, rand: Rand) {
  const ground = westernGrid(t, rand);
  const { half } = ground;
  const crossings = drawRiver(ground);
  const riverEdge = t.river ? half - 9 : half - 2;
  drawLakesAndRocks(ground, riverEdge);
  const turrets = drawPlateaus(ground, riverEdge);
  for (const c of crossings) turrets.push({ x: riverEdge - 1, y: c.y + 4 });
  mirrorTerrain(ground);
  if (!joinForts(ground)) return;

  return { ground, turrets };
}
