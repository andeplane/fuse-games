/**
 * Bot navigation. Two things are derived from a map, once, and cached: a graph of ledge-to-ledge moves for Workers,
 * and a coarse grid of free cells with shortest paths for the flyers. The Worker graph is found, not drawn: every
 * plausible move is flown through the real `moveUnit`, and a move is kept only if it lands on the same ledge from a
 * pixel either side of its launch point too. Both are pure functions of the map and the tuning using integer
 * arithmetic, so every peer derives the same tables; they are not round state.
 */
import {
  WIDTH,
  arenaOf,
  wrapDelta,
  wrapX,
  type Arena,
  type MapId,
} from "./maps.js";
import { RUN_SPEED, S, WORKER_HALF, WORKER_HEIGHT, speedy } from "./tuning.js";
import {
  type Edge,
  type Box,
  type Brush,
  SAMPLE,
  standable,
  LAUNCH_SLACK,
  holeBox,
  pileBox,
  fly,
  touchCost,
  trialMoves,
} from "./nav-trials.js";

// --- Worker graph ---------------------------------------------------------------------------------------------------

/** A place to touch a hive hole or a berry pile from. */
export interface Spot {
  /** The platform to stand on, and where on it. */
  node: number;
  x: number;
  /** The move to fly from there (an index into `edges`), or -1 when standing there already touches it. */
  edge: number;
  /** Steps from the launch to the touch. */
  cost: number;
}
export interface WorkerNav {
  /** Every move the bots know: the routes between platforms first, then the hops that only reach a hole or pile. */
  edges: readonly Edge[];
  /** Indices of the route edges leaving each platform. */
  out: readonly (readonly number[])[];
  /** Cheapest steps from platform to platform; UNREACHABLE when there is no way. */
  dist: readonly (readonly number[])[];
  /**
   * Per route edge and platform: the steps from that edge's landing to standing on the platform, with the walks
   * between landings and launches counted in full. UNREACHABLE when there is no way.
   */
  rest: readonly (readonly number[])[];
  /** Per team and hole, and per pile: where it can be touched from. Empty when nothing reaches it. */
  holes: readonly [readonly (readonly Spot[])[], readonly (readonly Spot[])[]];
  piles: readonly (readonly Spot[])[];
}
export const UNREACHABLE = 1_000_000;
const PER_PAIR = 3,
  PER_SPOT = 2;
/** A walking bot stops within this of where it is going. */
const STAND_SLACK = 3 * S;
const flip = (dir: -1 | 0 | 1): -1 | 0 | 1 =>
  dir === 0 ? 0 : dir < 0 ? 1 : -1;
const sameMove = (a: Edge, b: Edge): boolean =>
  a.from === b.from &&
  a.to === b.to &&
  a.x === b.x &&
  a.jump === b.jump &&
  a.first === b.first &&
  a.second === b.second;

/** Keep the first separated launches in each contiguous group of sorted candidates. */
function separatedLaunches<T>(
  candidates: readonly T[],
  limit: number,
  group: (candidate: T) => string,
  launch: (candidate: T) => number,
): T[] {
  const selected: T[] = [];
  let currentGroup = "";
  let launches: number[] = [];
  for (const candidate of candidates) {
    const key = group(candidate);
    if (key !== currentGroup) {
      currentGroup = key;
      launches = [];
    }
    const x = launch(candidate);
    if (
      launches.length < limit &&
      launches.every((at) => Math.abs(at - x) >= 3 * SAMPLE)
    ) {
      launches.push(x);
      selected.push(candidate);
    }
  }
  return selected;
}

function routeEdges(arena: Arena, speed: boolean, candidates: Edge[]) {
  const lands = (edge: Edge): boolean =>
    [edge.x, edge.x - LAUNCH_SLACK, edge.x + LAUNCH_SLACK].every(
      (at) => fly(arena, edge, at, speed, [])?.to === edge.to,
    );
  // The cheapest few per pair of platforms, from launch points well apart.
  candidates.sort(
    (a, b) => a.from - b.from || a.to - b.to || a.cost - b.cost || a.x - b.x,
  );
  const chosen = separatedLaunches(
    candidates,
    PER_PAIR,
    (edge) => `${edge.from}:${edge.to}`,
    (edge) => edge.x,
  );
  // The search runs left to right, so on its own it would give the two teams different routes. Every map is its own
  // mirror image and so is the motion, so the graph is made one too: a move is kept only if its mirror image also
  // lands (where two ledges meet, a landing on the very seam can count for either), and then both are in the graph.
  const twin = (index: number): number => {
    const solid = arena.solids[index]!;
    return arena.solids.findIndex(
      (other) =>
        other.y === solid.y &&
        other.w === solid.w &&
        other.h === solid.h &&
        other.x === WIDTH - solid.x - solid.w,
    );
  };
  const mirrorOf = (edge: Edge): Edge => ({
    ...edge,
    from: twin(edge.from),
    to: twin(edge.to),
    x: WIDTH - edge.x,
    lx: WIDTH - edge.lx,
    first: flip(edge.first),
    second: flip(edge.second),
  });
  const edges: Edge[] = [];
  const add = (edge: Edge): number => {
    const known = edges.findIndex((e) => sameMove(e, edge));
    if (known >= 0) return known;
    edges.push(edge);
    return edges.length - 1;
  };
  for (const edge of chosen) {
    const mirror = mirrorOf(edge);
    if (!lands(mirror)) continue;
    add(edge);
    add(mirror);
  }

  return { edges, add, mirrorOf };
}
function platforms(count: number, edges: Edge[]) {
  const out: number[][] = Array.from({ length: count }, () => []);
  const dist: number[][] = Array.from({ length: count }, (_, i) =>
    Array.from({ length: count }, (_, j) => (i === j ? 0 : UNREACHABLE)),
  );
  // Every hop also costs a short walk to its launch point.
  const WALK = 30;
  edges.forEach((edge, index) => {
    out[edge.from]!.push(index);
    const row = dist[edge.from]!;
    row[edge.to] = Math.min(row[edge.to]!, edge.cost + WALK);
  });
  for (let k = 0; k < count; k += 1)
    for (let i = 0; i < count; i += 1)
      for (let j = 0; j < count; j += 1) {
        const via = dist[i]![k]! + dist[k]![j]!;
        if (via < dist[i]![j]!) dist[i]![j] = via;
      }

  return { out, dist };
}

function relaxRoute(row: number[], after: number[], cost: number) {
  let changed = false;
  const count = row.length;
  for (let to = 0; to < count; to += 1) {
    const via = cost + after[to]!;
    if (via < row[to]!) {
      row[to] = via;
      changed = true;
    }
  }

  return changed;
}

function landingCosts(
  arena: Arena,
  speed: boolean,
  edges: Edge[],
  out: number[][],
) {
  const count = arena.solids.length;
  // The same again from each move's landing, with every walk at its real length. The flat allowance above makes two
  // ledges that meet at the screen edge look closer to everything than they are, and a Worker choosing its next move
  // by it alone would cross from one to the other for ever.
  const pace = speedy(RUN_SPEED, speed);
  const routes = edges.length;
  const links = edges.map((edge) => {
    const list: [number, number][] = [];
    for (const next of out[edge.to]!) {
      const way = walkWay(arena, edge.to, edge.lx, edges[next]!.x);
      if (way !== undefined)
        list.push([next, Math.trunc(Math.abs(way) / pace) + edges[next]!.cost]);
    }
    return list;
  });
  const rest: number[][] = edges.map((edge) =>
    Array.from({ length: count }, (_, to) =>
      to === edge.to ? 0 : UNREACHABLE,
    ),
  );
  for (let changed = true; changed;) {
    changed = false;
    for (let index = 0; index < routes; index += 1) {
      const row = rest[index]!;
      for (const [next, cost] of links[index]!) {
        const after = rest[next]!;

        if (relaxRoute(row, after, cost)) changed = true;
      }
    }
  }

  return rest;
}

function standingSpots(arena: Arena, boxes: Box[]): Spot[][] {
  // Where to touch each box from. Standing spots first: a place on a platform where the Worker's box overlaps it.
  return boxes.map((box) => {
    const list: Spot[] = [];
    arena.solids.forEach((solid, node) => {
      const lo = solid.x + 2 * S,
        hi = solid.x + solid.w - 2 * S;
      if (hi < lo) return;
      const x = Math.max(lo, Math.min(hi, box.x));
      const overlaps =
        solid.y > box.y - box.height &&
        solid.y - WORKER_HEIGHT < box.y &&
        Math.abs(x - box.x) + STAND_SLACK < WORKER_HALF + box.half;
      if (overlaps && standable(arena, x, solid.y))
        list.push({ node, x, edge: -1, cost: 0 });
    });
    return list;
  });
}

function mirroredTouch(
  arena: Arena,
  mirror: Edge,
  speed: boolean,
  target: Box[],
) {
  const centre = fly(arena, mirror, mirror.x, speed, target);
  if (!centre || centre.to !== mirror.to || centre.touched[0]! < 0) return -1;
  const left = fly(arena, mirror, mirror.x - LAUNCH_SLACK, speed, target);
  if (!left || left.touched[0]! < 0) return -1;
  const right = fly(arena, mirror, mirror.x + LAUNCH_SLACK, speed, target);
  if (!right) return -1;
  return touchCost(0, centre, left, right);
}

function addBrushes(
  arena: Arena,
  speed: boolean,
  {
    brushes,
    spots,
    boxes,
    mirrorOf,
    add,
  }: {
    brushes: Brush[];
    spots: Spot[][];
    boxes: Box[];
    mirrorOf: (edge: Edge) => Edge;
    add: (edge: Edge) => number;
  },
) {
  // Then the moves that brush it in flight, the quickest few per platform, each kept only with its mirror image.
  const holes = arena.holes[0].length;
  const twinBox = (box: number): number => {
    if (box < holes) return box + holes;
    if (box < 2 * holes) return box - holes;
    const pile = arena.piles[box - 2 * holes]!;
    return (
      2 * holes +
      arena.piles.findIndex(
        (other) => other.y === pile.y && other.x === WIDTH - pile.x,
      )
    );
  };
  brushes.sort(
    (a, b) =>
      a.box - b.box ||
      a.edge.from - b.edge.from ||
      a.cost - b.cost ||
      a.edge.x - b.edge.x,
  );
  const kept = separatedLaunches(
    brushes,
    PER_SPOT,
    (brush) => `${brush.box}:${brush.edge.from}`,
    (brush) => brush.edge.x,
  );
  const addSpot = (box: number, edge: Edge, cost: number): void => {
    const list = spots[box]!;
    // Standing there already touches it: no need to jump.
    if (list.some((spot) => spot.edge < 0 && spot.node === edge.from)) return;
    const index = add(edge);
    if (!list.some((spot) => spot.edge === index))
      list.push({ node: edge.from, x: edge.x, edge: index, cost });
  };
  for (const brush of kept) {
    const mirror = mirrorOf(brush.edge),
      other = twinBox(brush.box);
    const target = [boxes[other]!];

    const cost = mirroredTouch(arena, mirror, speed, target);
    if (cost < 0) continue;
    addSpot(brush.box, brush.edge, brush.cost);
    addSpot(other, mirror, cost);
  }
}

function buildWorkerNav(arena: Arena, speed: boolean): WorkerNav {
  const count = arena.solids.length;
  const boxes = [
    ...arena.holes[0].map(holeBox),
    ...arena.holes[1].map(holeBox),
    ...arena.piles.map(pileBox),
  ];
  const { routes: candidates, brushes } = trialMoves(arena, speed, boxes);

  const { edges, add, mirrorOf } = routeEdges(arena, speed, candidates);
  const { out, dist } = platforms(count, edges);
  const rest = landingCosts(arena, speed, edges, out);
  const spots = standingSpots(arena, boxes);
  const holes = arena.holes[0].length;
  addBrushes(arena, speed, { brushes, spots, boxes, mirrorOf, add });
  return {
    edges,
    out,
    dist,
    rest,
    holes: [spots.slice(0, holes), spots.slice(holes, 2 * holes)],
    piles: spots.slice(2 * holes),
  };
}

const workerNavs = new Map<string, WorkerNav>();
export function workerNav(mapId: MapId, speed: boolean): WorkerNav {
  const key = `${mapId}:${speed ? 1 : 0}`;
  let nav = workerNavs.get(key);
  if (!nav) {
    nav = buildWorkerNav(arenaOf(mapId), speed);
    workerNavs.set(key, nav);
  }
  return nav;
}

/**
 * The most moves a bot on `mapId` can be flying: the larger of the two speed variants' edge lists, so an index a
 * round carries (`BotMind.edge`) is in range whichever gate its unit has been through. For the checkpoint boundary,
 * which refuses an index no nav could have produced; the pilot itself indexes the nav of its own unit's speed.
 */
export const navEdgeCount = (mapId: MapId): number =>
  Math.max(
    workerNav(mapId, false).edges.length,
    workerNav(mapId, true).edges.length,
  );

/** The platform whose top is the surface at feet point (x, y), or -1. */
export function platformAt(arena: Arena, x: number, y: number): number {
  const at = wrapX(x);
  for (let i = 0; i < arena.solids.length; i += 1) {
    const solid = arena.solids[i]!;
    if (solid.y === y && at >= solid.x && at <= solid.x + solid.w) return i;
  }
  return -1;
}

/** The platform directly below (x, y): the surface something at that point stands over, or -1. */
export function platformBelow(arena: Arena, x: number, y: number): number {
  const at = wrapX(x);
  let best = -1;
  for (let i = 0; i < arena.solids.length; i += 1) {
    const solid = arena.solids[i]!;
    if (at < solid.x || at > solid.x + solid.w || solid.y < y) continue;
    if (best < 0 || solid.y < arena.solids[best]!.y) best = i;
  }
  return best;
}

/** Whether something solid stands in the way of a Worker that walks from `x` by `dx` along a platform top at `y`. */
function walled(arena: Arena, x: number, y: number, dx: number): boolean {
  const lo = Math.min(x, x + dx) - WORKER_HALF,
    hi = Math.max(x, x + dx) + WORKER_HALF;
  return arena.solids.some(
    (solid) =>
      solid.y < y &&
      solid.y + solid.h > y - WORKER_HEIGHT &&
      [0, -WIDTH, WIDTH, 2 * WIDTH].some(
        (shift) => solid.x + shift < hi && solid.x + shift + solid.w > lo,
      ),
  );
}

/**
 * How far, and which way, a Worker standing on platform `node` at `x` walks to reach `to` on it: the short way
 * round, or the long way on a platform that spans the screen when a block stands in the short one. Undefined when a
 * block cuts the platform in two between them.
 */
export function walkWay(
  arena: Arena,
  node: number,
  x: number,
  to: number,
): number | undefined {
  const solid = arena.solids[node]!;
  const short = wrapDelta(to, x);
  if (!walled(arena, x, solid.y, short)) return short;
  if (solid.w < WIDTH) return undefined;
  const long = short > 0 ? short - WIDTH : short + WIDTH;
  return walled(arena, x, solid.y, long) ? undefined : long;
}

/**
 * The edge to take from platform `from`, standing at `x`, toward platform `to`, and the steps the whole way takes:
 * the walk to the launch, the flight and everything after it. The edge is -1 when there is none.
 */
export function route(
  nav: WorkerNav,
  arena: Arena,
  from: number,
  x: number,
  to: number,
  speed: boolean,
): [edge: number, cost: number] {
  let best = -1,
    bestCost = UNREACHABLE;
  const pace = speedy(RUN_SPEED, speed);
  for (const index of nav.out[from] ?? []) {
    const edge = nav.edges[index]!;
    const way = walkWay(arena, from, x, edge.x);
    if (way === undefined) continue;
    const cost =
      Math.trunc(Math.abs(way) / pace) + edge.cost + nav.rest[index]![to]!;
    if (cost < bestCost) {
      best = index;
      bestCost = cost;
    }
  }
  return [best, bestCost];
}

export {
  CELL,
  COLS,
  ROWS,
  type FlyNav,
  cellOf,
  cellCentre,
  flyNav,
  flyToward,
} from "./nav-flyer.js";

export {
  type Edge,
  JUMP_NONE,
  JUMP_SHORT,
  JUMP_FULL,
  LAUNCH_SLACK,
  standable,
  edgeInput,
} from "./nav-trials.js";
