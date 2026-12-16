import { type Point, type BattleState, random } from "./battle-model.js";

export const distance2 = (a: Point, b: Point) =>
  (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const index = (s: BattleState, x: number, y: number) =>
  Math.floor(y) * s.cols + Math.floor(x);
export const blocked = (s: BattleState, x: number, y: number) =>
  x < 0 ||
  y < 0 ||
  x >= s.cols ||
  y >= s.rows ||
  s.walls[index(s, x, y)] === true;

export function positions(n: number, cols: number, rows: number): Point[] {
  if (n <= 2)
    return [
      { x: 2, y: rows / 2 },
      { x: cols - 2, y: rows / 2 },
    ].slice(0, n);
  if (n === 3)
    return [
      { x: cols / 2, y: 3 },
      { x: 3, y: rows - 4 },
      { x: cols - 3, y: rows - 4 },
    ];
  return [
    { x: 3, y: 3 },
    { x: cols - 3, y: 3 },
    { x: cols - 3, y: rows - 3 },
    { x: 3, y: rows - 3 },
  ];
}

type SetWall = (x: number, y: number, wall: boolean) => void;

function carveMaze(s: BattleState, set: SetWall) {
  const { cols: w, rows: h, walls } = s;
  walls.fill(true);
  const stack: Point[] = [{ x: 1, y: 1 }];
  set(1, 1, false);
  while (stack.length) {
    const p = stack[stack.length - 1]!;
    const choices = [
      [0, 2],
      [2, 0],
      [0, -2],
      [-2, 0],
    ].filter(([dx, dy]) => {
      const x = p.x + dx!,
        y = p.y + dy!;
      return x > 0 && y > 0 && x < w - 1 && y < h - 1 && walls[y * w + x];
    });
    if (!choices.length) {
      stack.pop();
      continue;
    }
    const [dx, dy] = choices[Math.floor(random(s) * choices.length)]!;
    const x = p.x + dx!,
      y = p.y + dy!;
    set(x, y, false);
    set((x + p.x) / 2, (y + p.y) / 2, false);
    stack.push({ x, y });
  }
  for (let i = 0; i < walls.length; i++)
    if (walls[i] && random(s) < 0.15) walls[i] = false;
}

function placeIslands(s: BattleState, set: SetWall) {
  const { cols: w, rows: h } = s;
  for (let i = 0; i < 10; i++) {
    const x = 4 + Math.floor(random(s) * (w / 2 - 9)),
      y = Math.floor(random(s) * (h - 6));
    const rw = 3 + Math.floor(random(s) * 4),
      rh = 3 + Math.floor(random(s) * 4);
    for (let a = x; a < x + rw; a++)
      for (let b = y; b < y + rh; b++) {
        set(a, b, true);
        set(w - 1 - a, b, true);
      }
  }
}

function patternWall(
  s: BattleState,
  x: number,
  y: number,
  gaps: readonly number[],
) {
  const { cols: w, rows: h } = s;
  let wall = false;
  switch (s.map) {
    case "random":
      wall = random(s) > 0.8;
      break;
    case "lanes":
      wall =
        (y === Math.floor(h / 3) || y === Math.floor((2 * h) / 3)) &&
        random(s) > 0.15;
      break;
    case "rooms":
      wall =
        (x % Math.floor(w / 4) === 0 &&
          Math.abs((y % Math.floor(h / 2)) - h / 4) > 1) ||
        (y === h / 2 && Math.abs((x % Math.floor(w / 4)) - w / 8) > 1);
      break;
    case "hourglass":
      wall = Math.abs(x - w / 2) < 4 && !gaps.some((g) => y >= g && y < g + 3);
      break;
    case "fortress":
      wall =
        s.cores.some((c) => Math.hypot(c.x - x, c.y - y) < 15) &&
        random(s) < 0.55;
      break;
  }
  return wall;
}

function fillPattern(s: BattleState, set: SetWall) {
  const { cols: w, rows: h } = s;
  // The seeded sequence consumes these three draws for every pattern, even when only the hourglass uses them.
  const gaps = Array.from({ length: 3 }, () => Math.floor(random(s) * (h - 3)));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) set(x, y, patternWall(s, x, y, gaps));
}

function connectCores(s: BattleState, set: SetWall) {
  const { cols: w, rows: h } = s;
  // Every core has open spawn space and a connected route to the central arena.
  for (const c of s.cores) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (
          s.cores.length <= 2
            ? Math.abs(x + 0.5 - c.x) < 2.1
            : distance2(c, { x, y }) <= 18
        )
          set(x, y, false);
      }
    for (let step = 0; step <= 2 * w; step++) {
      const t = step / (2 * w),
        x = Math.floor(c.x + (w / 2 - c.x) * t),
        y = Math.floor(c.y + (h / 2 - c.y) * t);
      set(x, y, false);
      set(x, y - 1, false);
      set(x - 1, y, false);
    }
  }
}

function placeSites(s: BattleState, set: SetWall) {
  const { cols: w, rows: h } = s;
  for (const y of [1 / 3, 2 / 3])
    for (const x of [1 / 4, 1 / 2, 3 / 4]) {
      const col = Math.round(w * x),
        row = Math.round(h * y);
      s.sites.push({ x: col + 0.5, y: row + 0.5 });
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          set(col + dx, row + dy, dx === 0 && dy === 0);
    }
}

export function generateMap(s: BattleState) {
  const { cols: w, rows: h, walls } = s;
  const set = (x: number, y: number, wall: boolean) => {
    if (x >= 0 && y >= 0 && x < w && y < h) walls[y * w + x] = wall;
  };
  if (s.map === "maze") carveMaze(s, set);
  else if (s.map === "islands") placeIslands(s, set);
  else fillPattern(s, set);
  connectCores(s, set);
  placeSites(s, set);
}
