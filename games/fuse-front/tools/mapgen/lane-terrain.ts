import {
  DIRS,
  traceLine,
  type Tile,
  type Lane,
} from "../../src/engine/index.js";
import type { LaneTemplate } from "./lanes.js";
import { imageOf, type Rand } from "./placement.js";
/** A base corner's distance from the map's edges, and the half-size of the open square about it. */
export const INSET = 12;
export const BASE = 11;
/** A lane is carved this many tiles either side of its path: five tiles wide. */
export const HALF_WIDTH = 2;
/**
 * Turns the walkable ground (`.` and `=`) that tile `from` cannot walk to (8 directions, no corner cutting) into rock,
 * returning per tile whether it was reached. The grid's border must be rock.
 */
function keepReachable(
  grid: string[],
  width: number,
  from: number,
): Uint8Array {
  const walk = (at: number) => grid[at] === "." || grid[at] === "=";
  const reached = new Uint8Array(grid.length);
  const queue = [from];
  reached[from] = 1;
  while (queue.length > 0) {
    const at = queue.pop()!;
    for (const [dx, dy] of DIRS) {
      const to = at + dy * width + dx;
      if (reached[to] || !walk(to)) continue;
      if (dx !== 0 && dy !== 0 && (!walk(at + dx) || !walk(at + dy * width)))
        continue;
      reached[to] = 1;
      queue.push(to);
    }
  }
  for (let at = 0; at < grid.length; at++)
    if (!reached[at] && walk(at)) grid[at] = "#";
  return reached;
}

export const at = (p: Tile, dx: number, dy: number) => ({
  x: p.x + dx,
  y: p.y + dy,
});

function laneLayout(t: LaneTemplate) {
  const N = t.size;
  const shape = { width: N, height: N, symmetry: "rotate" as const };
  const image = (p: Tile) => imageOf(shape, p.x, p.y);
  const grid = new Array<string>(N * N).fill(".");
  const get = (x: number, y: number) =>
    x < 1 || y < 1 || x >= N - 1 || y >= N - 1 ? "#" : grid[y * N + x]!;
  /** Sets a tile and its image; the border stays rock. */
  const set = (x: number, y: number, c: string) => {
    if (x < 1 || y < 1 || x >= N - 1 || y >= N - 1) return;
    const to = image({ x, y });
    grid[y * N + x] = grid[to.y * N + to.x] = c;
  };
  const c0 = { x: INSET, y: N - 1 - INSET },
    c1 = image(c0);
  // The forts stand in a row across the base corner, each with its home flag at (+2, -2).
  const count = t.players / 2;
  const homes = Array.from({ length: count }, (_, k) => {
    const d = ((2 * k - count + 1) * (count === 2 ? 6 : 5)) / 2;
    return at(c0, d - 3, d + 3);
  });
  const mid = [at(c0, 8, -8), image(at(c0, 8, -8))];
  const top = [
    at(c0, 0, -12),
    { x: INSET, y: INSET + 12 },
    { x: INSET + 12, y: INSET },
    at(c1, -12, 0),
  ];
  const paths: [Lane["name"], Tile[]][] =
    t.lanes === 1
      ? [["mid", mid]]
      : [
          ["top", top],
          ["mid", mid],
          ["bot", top.map(image).reverse()],
        ];
  return { N, image, grid, get, set, c0, c1, homes, paths };
}

export type Layout = ReturnType<typeof laneLayout>;

function laneDistances({ N, paths, c0, c1 }: Layout) {
  /** Each lane's traced tiles from team 0's base, and every tile's distance (either axis) to the nearest, up to 9. */
  const traced = paths.map(([, path]) => {
    const tiles: Tile[] = [];
    for (let i = 1; i < path.length; i++)
      // Each leg after the first starts on the tile the one before ended on.
      traceLine(path[i - 1]!, path[i]!, (x, y, dx, dy) =>
        i > 1 && dx === 0 && dy === 0 ? true : tiles.push({ x, y }) > 0,
      );
    return tiles;
  });
  const distance = new Uint8Array(N * N).fill(9);
  for (const p of traced.flat())
    for (let dy = -8; dy <= 8; dy++)
      for (let dx = -8; dx <= 8; dx++) {
        const [x, y] = [p.x + dx, p.y + dy];
        if (x >= 0 && y >= 0 && x < N && y < N)
          distance[y * N + x] = Math.min(
            distance[y * N + x]!,
            Math.max(Math.abs(dx), Math.abs(dy)),
          );
      }
  const laneNear = (p: Tile, reach: number) =>
    distance[p.y * N + p.x]! <= reach;
  const nearBase = (p: Tile, reach: number) =>
    [c0, c1].some(
      (c) => Math.max(Math.abs(c.x - p.x), Math.abs(c.y - p.y)) <= reach,
    );
  return { traced, laneNear, nearBase };
}

export type Distances = ReturnType<typeof laneDistances>;

function scatterRocks(
  { N, image, get, set }: Layout,
  { nearBase, laneNear }: Distances,
  rand: Rand,
) {
  const clumps: Tile[] = [];
  for (let tries = 0; tries < 900; tries++) {
    const p = { x: rand.range(2, N / 2 - 1), y: rand.range(2, N - 3) };
    const far = (o: Tile) => (o.x - p.x) ** 2 + (o.y - p.y) ** 2 >= 49;
    if (!clumps.every(far) || !clumps.map(image).every(far)) continue;
    if (laneNear(p, HALF_WIDTH + 4) || nearBase(p, BASE + 4)) continue;
    clumps.push(p);
    const [rx, ry] = [rand.range(1, 3), rand.range(1, 3)];
    for (let y = p.y - ry; y <= p.y + ry; y++)
      for (let x = p.x - rx; x <= p.x + rx; x++) {
        const d =
          ((x - p.x) ** 2 * 100) / (rx * rx) +
          ((y - p.y) ** 2 * 100) / (ry * ry);
        if (
          d <= 70 + rand.int(50) &&
          get(x, y) === "." &&
          !laneNear({ x, y }, HALF_WIDTH + 1)
        )
          set(x, y, "#");
      }
  }
}

function clearLanes({ paths, get, set }: Layout, { traced }: Distances) {
  for (const [index, [name]] of paths.entries())
    for (const p of traced[index]!)
      for (let y = p.y - HALF_WIDTH; y <= p.y + HALF_WIDTH; y++)
        for (let x = p.x - HALF_WIDTH; x <= p.x + HALF_WIDTH; x++)
          // Top and bot bridge the river (each other's image, so a bridge already laid stays one); mid fords it.
          set(x, y, "~=".includes(get(x, y)) && name !== "mid" ? "=" : ".");
}

function drawTerrain(layout: Layout, distances: Distances, rand: Rand) {
  const { N, c0, set, grid } = layout;
  // The river along the other diagonal, then jungle rocks clear of the lanes, the bases and the river's fords.
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) if (Math.abs(x - y) <= 2) set(x, y, "~");
  const ford = Math.round(N * 0.3);
  scatterRocks(layout, distances, rand);
  for (let y = ford - 2; y <= ford + 2; y++)
    for (let x = ford - 2; x <= ford + 2; x++) set(x, y, ".");
  clearLanes(layout, distances);
  for (let y = c0.y - BASE; y <= c0.y + BASE; y++)
    for (let x = c0.x - BASE; x <= c0.x + BASE; x++) set(x, y, ".");
  for (let i = 0; i < N; i++)
    grid[i] = grid[(N - 1) * N + i] = grid[i * N] = grid[i * N + N - 1] = "#";
}

export function laneTerrain(t: LaneTemplate, rand: Rand) {
  const layout = laneLayout(t);
  const distances = laneDistances(layout);
  drawTerrain(layout, distances, rand);
  const { N, grid, homes, c1 } = layout;
  // Keep only the ground the first fort walks to; the other base must be on it.
  if (!keepReachable(grid, N, homes[0]!.y * N + homes[0]!.x)[c1.y * N + c1.x])
    return;

  return { layout, distances };
}
