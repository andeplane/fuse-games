/**
 * Where the frogs of one board sit, in CSS px of the play box. Pure: the same (count, shape, layoutSeed, box) always
 * gives the same layout, so the frame on screen and the hit test that reads a pointerdown agree.
 *
 * Every frog sits on a staggered (hex) lattice whose neighbours are one pitch apart, plus a little seeded jitter. The
 * pitch is never below `2r + gap + 2·jitter`, so two frogs' tap circles never touch, and the lattice plus the jitter
 * and the radius stays inside the box. On a tight box the layout first drops the jitter, then tries other row
 * arrangements, and only then shrinks the frogs, never below `MIN_R`.
 */

export interface LayoutInput {
  count: number;
  /** Silhouette 0..3: wide band, tall column, diamond, arc. */
  shape: number;
  layoutSeed: number;
  width: number;
  height: number;
  /** A small non-interactive thumbnail (opponents, the TV): no tap-size floor. */
  compact?: boolean;
}

export interface FrogSpot {
  x: number;
  y: number;
  /** Drawn radius: the whole frog (body, legs, eyes) fits inside it. */
  r: number;
}

export interface BoardLayout {
  frogs: FrogSpot[];
  /** Tap circle radius around each centre (the frog's whole drawn circle). */
  hitR: number;
  /** Drawing scale: frog radius over `BASE_R`. */
  scale: number;
  /** The guaranteed clear gap between two tap circles; a tap within `hitR + gap / 2` of a centre still counts. */
  gap: number;
}

/** A tap circle is at least 48 CSS px across, aims for 56 to 80, and stops growing at 96 so an iPad's frogs stay frogs. */
export const MIN_R = 24;
export const TARGET_R = 28;
export const MAX_R = 64;
export const GAP = 8;
export const BASE_R = 32;
/** Jitter as a fraction of the radius, tried in order on a tight box. */
const JITTER_STEPS = [0.16, 0.08, 0];
/** The pitch may grow past its minimum by this much on a roomy box, so a silhouette keeps its shape. */
const MAX_SPREAD = 1.45;
/** A silhouette is kept while its frogs are at least this fraction of the roomiest arrangement's. */
const KEEP_SHAPE = 0.8;
const ROW = Math.sqrt(3) / 2;

const COMPACT = { min: 3, target: 3, max: 48, gap: 2 } as const;
const NORMAL = { min: MIN_R, target: TARGET_R, max: MAX_R, gap: GAP } as const;

/** A lattice point: `x` in pitches (half steps between rows), `row` counted down from the top. */
interface Cell {
  x: number;
  row: number;
}

/** Rows of `widths` frogs, each centred, staggered by half a pitch against its neighbours. */
function rowsOf(widths: readonly number[]): Cell[] {
  const cells: Cell[] = [];
  let previousParity = -1;
  let flip = 1;
  widths.forEach((width, row) => {
    // A centred row of an odd width sits on whole pitches, an even one on halves; two neighbours of the same parity
    // would stack frogs straight above each other, so the second shifts by half a pitch, alternating sides.
    let shift = 0;
    const parity = width % 2;
    if (parity === previousParity) {
      shift = 0.5 * flip;
      flip = -flip;
    }
    previousParity = (parity + (shift === 0 ? 0 : 1)) % 2;
    for (let i = 0; i < width; i += 1)
      cells.push({ x: i - (width - 1) / 2 + shift, row });
  });
  return cells;
}

function band(count: number): number[] {
  const rows = count <= 5 ? 2 : count <= 9 ? 2 : 3;
  return balanced(count, rows);
}

function balanced(count: number, rows: number): number[] {
  const widths: number[] = [];
  let left = count;
  for (let row = 0; row < rows; row += 1) {
    const width = Math.ceil(left / (rows - row));
    widths.push(width);
    left -= width;
  }
  return widths;
}

function column(count: number): number[] {
  const widths: number[] = [];
  let left = count;
  for (let row = 0; left > 0; row += 1) {
    const width = Math.min(
      left,
      row % 2 === 0 ? 2 : 1 + (count > 6 ? 1 : 0) + (row % 2),
    );
    widths.push(width);
    left -= width;
  }
  return widths;
}

const DIAMONDS: Record<number, number[]> = {
  4: [1, 2, 1],
  5: [2, 3],
  6: [1, 2, 2, 1],
  7: [2, 3, 2],
  8: [1, 2, 3, 2],
  9: [1, 2, 3, 2, 1],
  10: [2, 3, 3, 2],
  11: [1, 2, 3, 3, 2],
  12: [2, 3, 4, 3],
};

/** A smile: a bottom row with two arms that climb outward half a pitch per row. Flipped by the seed. */
function arc(count: number, up: boolean): Cell[] {
  const arms = Math.max(
    1,
    Math.min(Math.floor((count - 2) / 2), Math.round(count / 4)),
  );
  const base = count - 2 * arms;
  const rows = arms + 1;
  const cells: Cell[] = [];
  const bottom = up ? rows - 1 : 0;
  for (let i = 0; i < base; i += 1)
    cells.push({ x: i - (base - 1) / 2, row: bottom });
  for (let j = 1; j <= arms; j += 1) {
    const reach = (base - 1) / 2 + 0.5 * j;
    const row = up ? rows - 1 - j : j;
    cells.push({ x: -reach, row }, { x: reach, row });
  }
  return cells.sort((a, b) => a.row - b.row || a.x - b.x);
}

function preferred(count: number, shape: number, seed: number): Cell[] {
  switch (((shape % 4) + 4) % 4) {
    case 0:
      return rowsOf(band(count));
    case 1:
      return rowsOf(column(count));
    case 2:
      return rowsOf(
        DIAMONDS[count] ??
          balanced(count, Math.max(1, Math.round(Math.sqrt(count)))),
      );
    default:
      return arc(count, (seed & 1) === 0);
  }
}

/** Plain staggered grids of every row count: the arrangements a tight box falls back to. */
function fallbacks(count: number): Cell[][] {
  const grids: Cell[][] = [];
  for (let rows = 1; rows <= count; rows += 1)
    grids.push(rowsOf(balanced(count, rows)));
  return grids;
}

interface Fit {
  cells: Cell[];
  r: number;
  jitter: number;
}

/** The largest radius (up to `max`) these cells take in the box at a jitter fraction, by the pitch rule. */
function fit(
  cells: Cell[],
  jitter: number,
  width: number,
  height: number,
  max: number,
  gap: number,
): Fit {
  const xs = cells.map((cell) => cell.x);
  const rows = cells.map((cell) => cell.row);
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = (Math.max(...rows) - Math.min(...rows)) * ROW;
  // pitch = r(2 + 2f) + gap; pitch·span + 2r(1 + f) <= side.
  const k = 2 + 2 * jitter;
  const limit = (side: number, span: number) =>
    (side - gap * span) / (k * (span + 1));
  const r = Math.min(max, limit(width, spanX), limit(height, spanY));
  return { cells, r, jitter };
}

/** A small seeded generator (mulberry32) for the jitter; layout only, never gameplay. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Bounds = {
  width: number;
  height: number;
  limits: typeof NORMAL | typeof COMPACT;
};

function roomiestFit(count: number, { width, height, limits }: Bounds) {
  const gap = limits.gap;
  // The roomiest plain arrangement, with jitter only where it still reaches the target.
  let roomiest: Fit | undefined;
  for (const cells of fallbacks(count)) {
    for (const jitter of JITTER_STEPS) {
      const option = fit(cells, jitter, width, height, limits.max, gap);
      if (option.r >= limits.target) {
        if (!roomiest || option.r > roomiest.r) roomiest = option;
        break;
      }
      if (
        jitter === 0 &&
        (!roomiest || (roomiest.r < limits.target && option.r > roomiest.r))
      )
        roomiest = option;
    }
  }
  return roomiest;
}

function chooseFit(
  first: Cell[],
  roomiest: Fit | undefined,
  { width, height, limits }: Bounds,
) {
  const gap = limits.gap;
  // Keep the silhouette, giving up jitter first, while its frogs reach the target and are not much smaller than the
  // roomiest arrangement's; otherwise change the arrangement before shrinking the frogs.
  let chosen: Fit | undefined;
  for (const jitter of JITTER_STEPS) {
    const option = fit(first, jitter, width, height, limits.max, gap);
    if (
      option.r >= limits.target &&
      option.r >= KEEP_SHAPE * (roomiest?.r ?? 0)
    ) {
      chosen = option;
      break;
    }
  }
  return chosen ?? roomiest;
}

export function layoutBoard(input: LayoutInput): BoardLayout {
  const { width, height, layoutSeed } = input;
  const count = Math.max(0, Math.floor(input.count));
  const limits = input.compact ? COMPACT : NORMAL;
  const gap = limits.gap;
  if (count === 0 || !(width > 0) || !(height > 0)) {
    return { frogs: [], hitR: limits.min, scale: limits.min / BASE_R, gap };
  }
  const first = preferred(count, input.shape, layoutSeed);
  const bounds = { width, height, limits };
  const chosen = chooseFit(first, roomiestFit(count, bounds), bounds);
  const { cells, jitter } =
    chosen ?? fit(first, 0, width, height, limits.max, gap);
  const r = Math.max(
    limits.min,
    Math.floor((chosen?.r ?? limits.min) * 100) / 100,
  );
  const j = r * jitter;
  const minPitch = 2 * r + gap + 2 * j;
  const xs = cells.map((cell) => cell.x);
  const ys = cells.map((cell) => cell.row * ROW);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(...xs) - minX;
  const spanY = Math.max(...ys) - minY;
  const room = (side: number, span: number) =>
    span === 0 ? minPitch * MAX_SPREAD : (side - 2 * (r + j) - 0.02) / span; // 0.02: float slack at the edge
  // The pitch along each axis grows with the box, never below the minimum, never far past it, and the two stay
  // within MAX_SPREAD of each other so a silhouette is not stretched out of shape.
  let pitchX = Math.min(
    minPitch * MAX_SPREAD,
    Math.max(minPitch, room(width, spanX)),
  );
  let pitchY = Math.min(
    minPitch * MAX_SPREAD,
    Math.max(minPitch, room(height, spanY)),
  );
  pitchX = Math.min(pitchX, pitchY * MAX_SPREAD);
  pitchY = Math.min(pitchY, pitchX * MAX_SPREAD);
  const offsetX = (width - spanX * pitchX) / 2;
  const offsetY = (height - spanY * pitchY) / 2;
  const next = random(
    layoutSeed ^ Math.imul(count, 0x9e3779b1) ^ (input.shape << 8),
  );
  const frogs = cells.map((cell, i) => {
    const angle = next() * Math.PI * 2;
    const reach = j * Math.sqrt(next());
    return {
      x: offsetX + (xs[i]! - minX) * pitchX + Math.cos(angle) * reach,
      y: offsetY + (ys[i]! - minY) * pitchY + Math.sin(angle) * reach,
      r,
    };
  });
  return { frogs, hitR: r, scale: r / BASE_R, gap };
}

/**
 * The frog a point (CSS px of the box) taps: the nearest centre within `hitR + gap / 2`, or -1. Circles never overlap,
 * so at most one frog is ever that close; the nearest-centre rule keeps the answer unique on the shared border.
 */
export function hitFrog(layout: BoardLayout, x: number, y: number): number {
  const reach = layout.hitR + layout.gap / 2;
  let best = -1;
  let bestDistance = reach * reach;
  layout.frogs.forEach((frog, i) => {
    const distance = (frog.x - x) ** 2 + (frog.y - y) ** 2;
    if (distance <= bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  return best;
}
