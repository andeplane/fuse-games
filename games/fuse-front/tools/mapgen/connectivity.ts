import { DIRS, type Tile } from "../../src/engine/index.js";

/** Both generators keep a solid border so a neighbour of an open tile is always in bounds. */
export function sealBorder(grid: string[], width: number) {
  const lastRow = grid.length - width;
  for (let x = 0; x < width; x++) grid[x] = grid[lastRow + x] = "#";
  for (let start = 0; start < grid.length; start += width)
    grid[start] = grid[start + width - 1] = "#";
}

const walkable = (tile: string | undefined) => tile === "." || tile === "=";

/** Only the component accessible from the first fort stays open. No diagonal corner cutting. */
export function connectedGround(grid: string[], width: number, fort: Tile) {
  const walk = (i: number) => walkable(grid[i]);
  const reached = new Uint8Array(grid.length);
  const start = fort.y * width + fort.x;
  const queue = [start];
  reached[start] = 1;
  while (queue.length) {
    const at = queue.pop()!;
    for (const [dx, dy] of DIRS) {
      const row = dy * width;
      const to = at + row + dx;
      if (reached[to] || !walk(to)) continue;
      if (dx && dy && (!walk(at + dx) || !walk(at + row))) continue;
      reached[to] = 1;
      queue.push(to);
    }
  }
  return reached;
}

export function coverDisconnected(grid: string[], reached: Uint8Array) {
  for (let i = 0; i < grid.length; i++)
    if (!reached[i] && walkable(grid[i])) grid[i] = "#";
}
