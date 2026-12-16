import {
  HEIGHT,
  WIDTH,
  arenaOf,
  wrapDelta,
  wrapX,
  type Arena,
  type MapId,
} from "./maps.js";
import { QUEEN_HALF, QUEEN_HEIGHT, S } from "./tuning.js";

export const CELL = 6 * S;
export const COLS = WIDTH / CELL,
  ROWS = Math.ceil(HEIGHT / CELL);
const CELLS = COLS * ROWS;
export interface FlyNav {
  free: readonly boolean[];
  /** For every cell, the nearest free cell (itself when free). */
  nearest: readonly number[];
  /** Each cell's free neighbours, in plain order and in mirrored order. */
  around: readonly [
    readonly (readonly number[])[],
    readonly (readonly number[])[],
  ];
  /** Per target cell searched so far: for every cell, its neighbour on a shortest way to the target, or -1. */
  ways: Map<number, Int16Array>;
}

const cellIndex = (col: number, row: number): number =>
  row * COLS + (((col % COLS) + COLS) % COLS);
export const cellOf = (x: number, y: number): number =>
  cellIndex(
    Math.floor(wrapX(x) / CELL),
    Math.max(0, Math.min(ROWS - 1, Math.floor(y / CELL))),
  );
/** A cell's centre in subpixels. */
export const cellCentre = (cell: number): { x: number; y: number } => ({
  x: (cell % COLS) * CELL + CELL / 2,
  y: Math.floor(cell / COLS) * CELL + CELL / 2,
});

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

const MIRRORED: readonly (readonly [number, number])[] = NEIGHBOURS.map(
  ([dc, dr]) => [-dc, dr],
);

function freeCells(arena: Arena) {
  // A cell is free when a flyer centred in it, with a pixel to spare at each side and half a pixel above and below,
  // is on the screen and touches no platform.
  const half = QUEEN_HALF + S,
    reach = Math.trunc((QUEEN_HEIGHT + S) / 2);
  const free: boolean[] = [];
  for (let cell = 0; cell < CELLS; cell += 1) {
    const { x, y } = cellCentre(cell);
    free.push(
      y - reach >= 0 &&
        y + reach <= HEIGHT &&
        !arena.solids.some((solid) =>
          [0, -WIDTH, WIDTH].some(
            (shift) =>
              x + half > solid.x + shift &&
              x - half < solid.x + shift + solid.w &&
              y + reach > solid.y &&
              y - reach < solid.y + solid.h,
          ),
        ),
    );
  }

  return free;
}
function connections(free: boolean[]) {
  const neighbours = (
    cell: number,
    order: readonly (readonly [number, number])[],
  ): number[] => {
    const col = cell % COLS,
      row = Math.floor(cell / COLS);
    const open = (dc: number, dr: number): boolean =>
      row + dr >= 0 && row + dr < ROWS && free[cellIndex(col + dc, row + dr)]!;
    const list: number[] = [];
    for (const [dc, dr] of order)
      if (
        open(dc, dr) &&
        (dc === 0 || dr === 0 || (open(dc, 0) && open(0, dr)))
      )
        list.push(cellIndex(col + dc, row + dr));
    return list;
  };
  const plain = Array.from({ length: CELLS }, (_, cell) =>
      neighbours(cell, NEIGHBOURS),
    ),
    mirror = Array.from({ length: CELLS }, (_, cell) =>
      neighbours(cell, MIRRORED),
    );

  return [plain, mirror] as const;
}

function lineOfSight(arena: Arena) {
  /** Whether the straight line between two cell centres stays out of every platform. */
  const inSolid = (x: number, y: number): boolean =>
    arena.solids.some(
      (solid) =>
        y > solid.y &&
        y < solid.y + solid.h &&
        wrapDelta(x, solid.x + (solid.w >> 1)) * 2 < solid.w &&
        wrapDelta(x, solid.x + (solid.w >> 1)) * 2 > -solid.w,
    );
  const clear = (
    from: { x: number; y: number },
    dc: number,
    dr: number,
  ): boolean => {
    const steps = 2 * Math.max(Math.abs(dc), Math.abs(dr));
    for (let k = 1; k < steps; k += 1)
      if (
        inSolid(
          from.x + Math.trunc((dc * CELL * k) / steps),
          from.y + Math.trunc((dr * CELL * k) / steps),
        )
      )
        return false;
    return true;
  };

  return clear;
}

// The nearest free cell in plain sight, found ring by ring: one on the far side of a platform is no use to a
// flyer in the gap under it. A ring is scanned from the cell's own side inward, so a tie resolves the same way on
// both halves of the map. Where no free cell is in sight, the nearest of all.

function nearestCell(
  cell: number,
  free: boolean[],
  clear: ReturnType<typeof lineOfSight>,
) {
  const col = cell % COLS,
    row = Math.floor(cell / COLS);
  const side = col < COLS / 2 ? 1 : -1;
  const centre = cellCentre(cell);
  let hidden = -1;

  if (free[cell]) return cell;
  for (let ring = 1; ring < COLS; ring++) {
    for (let dr = -ring; dr <= ring; dr++) {
      const across = ring - Math.abs(dr);
      for (const dc of across === 0 ? [0] : [-across * side, across * side]) {
        const other = cellIndex(col + dc, row + dr);
        if (row + dr < 0 || row + dr >= ROWS || !free[other]) continue;

        if (clear(centre, dc, dr)) return other;
        if (hidden < 0) hidden = other;
      }
    }
  }
  return Math.max(0, hidden);
}

function buildFlyNav(arena: Arena): FlyNav {
  const free = freeCells(arena);
  const around = connections(free);
  const clear = lineOfSight(arena);
  const nearest = free.map((_, cell) => nearestCell(cell, free, clear));
  return { free, nearest, around, ways: new Map() };
}

const flyNavs = new Map<MapId, FlyNav>();
export function flyNav(mapId: MapId): FlyNav {
  let nav = flyNavs.get(mapId);
  if (!nav) {
    nav = buildFlyNav(arenaOf(mapId));
    flyNavs.set(mapId, nav);
  }
  return nav;
}

/**
 * Shortest ways to `target` from every cell, searched once per target and kept. A search from a target on the right
 * half looks at its neighbours in mirrored order, so the ways to two mirrored targets are mirror images and neither
 * team's flyers get the better line.
 */
function waysTo(nav: FlyNav, target: number): Int16Array {
  let next = nav.ways.get(target);
  if (next) return next;
  next = new Int16Array(CELLS).fill(-1);
  next[target] = target;
  const around = nav.around[target % COLS < COLS / 2 ? 0 : 1];
  const queue = [target];
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head]!;
    for (const other of around[cell]!)
      if (next[other]! < 0) {
        next[other] = cell;
        queue.push(other);
      }
  }
  nav.ways.set(target, next);
  return next;
}

/** Cells a flyer looks ahead along its way: far enough to fly a line, near enough not to cut through a platform. */
const AHEAD = 2;

/**
 * Where a flyer whose centre is at (x, y) should head right now to reach (tx, ty): the target itself when it is in
 * this cell or within the next few, otherwise the centre of a cell a little ahead on the shortest free way round the
 * platforms.
 */
export function flyToward(
  mapId: MapId,
  x: number,
  y: number,
  tx: number,
  ty: number,
): { x: number; y: number } {
  const nav = flyNav(mapId);
  const to = nav.nearest[cellOf(tx, ty)]!;
  const next = waysTo(nav, to);
  let cell = nav.nearest[cellOf(x, y)]!;
  for (let hop = 0; hop < AHEAD; hop += 1) {
    const step = next[cell]!;
    if (cell === to || step < 0) return { x: tx, y: ty };
    cell = step;
  }
  return cell === to ? { x: tx, y: ty } : cellCentre(cell);
}
