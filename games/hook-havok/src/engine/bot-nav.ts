/**
 * Bot navigation (11C): a graph of ledge-to-ledge moves for one map and its
 * movement tuning, and the pilot that flies them. The graph is found, not
 * drawn: when a map is first used, every plausible move is flown by this same
 * pilot through the real keeper step, and only the moves that land are kept.
 * Everything here is a pure function of the map, the tuning and the keeper,
 * using the engine's own arithmetic (+, −, ×, ÷, sqrt and rounding), so every
 * peer builds the same graph and steers the same way.
 */
import { MAPS, type Platform } from "./maps.js";
import { S, createWorld, type Tuning } from "./world.js";
import { step } from "./step.js";

import {
  FALL,
  DROP,
  JUMP,
  HOOK,
  TASK_NONE,
  physics,
  standingOn,
  drive,
  type Edge,
  type EdgeKind,
  type Physics,
  type Course,
  type NavGraph,
  clamp,
} from "./bot-pilot.js";

/** At most this many edges; the checkpoint bounds an edge index by the real count. */
export const MAX_EDGES = 1024;
/** Edges kept per ordered pair of ledges. */
const PER_PAIR = 2;
const TRIAL_TICKS = 240;

function trial(
  tuning: Tuning,
  platforms: readonly Platform[],
  ph: Physics,
  e: Edge,
  startX: number,
): number {
  const w = createWorld(tuning, 0);
  Object.assign(w, {
    x: Math.round(startX * S),
    feet: platforms[e.from]![1] * S - 1,
    vx: 0,
    vy: 0,
    grounded: true,
  });
  const course: Course = { edge: 0, hop: -1, task: TASK_NONE },
    list = [e];
  let left = false;
  for (let t = 0; t < TRIAL_TICKS; t += 3) {
    const here = standingOn(w, platforms);
    if (here === e.to) return t;
    if (w.respawn || w.deaths) return -1;
    if (here >= 0 && here !== e.from) return -1;
    if (here < 0) left = true;
    else if (left) return -1;
    w.input = drive(w, course, list, platforms, ph);
    for (let s = 0; s < 3; s++) step(w);
  }
  return -1;
}
/** Candidate moves from ledge a to ledge b, grouped by preference. */
function candidates(
  platforms: readonly Platform[],
  a: number,
  b: number,
): Edge[][] {
  const [ax, ay, aw] = platforms[a]!,
    [bx, by, bw, bh] = platforms[b]!,
    gap = Math.max(0, bx - (ax + aw), ax - (bx + bw));
  if (gap > 640 || ay - by > 600) return [];
  const side: -1 | 1 = bx + bw / 2 >= ax + aw / 2 ? 1 : -1,
    edgeX = side > 0 ? ax + aw - 20 : ax + 20,
    lo = Math.max(ax, bx) + 20,
    hi = Math.min(ax + aw, bx + bw) - 20,
    mid = hi >= lo ? Math.round((lo + hi) / 2) : undefined;
  const make = (kind: EdgeKind, x: number, dir: -1 | 0 | 1, hx = 0, hy = 0) =>
    ({ from: a, to: b, kind, x, dir, ax: hx, ay: hy, cost: 0 }) as Edge;
  const hook = (x: number) =>
    make(
      HOOK,
      x,
      0,
      Math.round(clamp(x, bx + 14, bx + bw - 14)),
      Math.round(by + bh / 2),
    );
  if (by < ay - 8)
    return [
      [
        ...(mid === undefined ? [] : [make(JUMP, mid, 0)]),
        make(JUMP, edgeX, side),
      ],
      [...(mid === undefined ? [] : [hook(mid)]), hook(edgeX)],
    ];
  if (by > ay + 8)
    return [
      [
        ...(mid === undefined ? [] : [make(DROP, mid, 0)]),
        make(FALL, edgeX, side),
        make(JUMP, edgeX, side),
      ],
    ];
  return [[make(JUMP, edgeX, side)]];
}
/** Kept only if it lands from a run-up and from a standstill at the launch point. */
function verify(
  tuning: Tuning,
  platforms: readonly Platform[],
  ph: Physics,
  e: Edge,
): number {
  const [px, , width] = platforms[e.from]!,
    inside = (x: number) => clamp(x, px + 18, px + width - 18),
    starts = e.dir ? [e.x - e.dir * 60, e.x] : [e.x - 50, e.x + 50];
  let cost = -1;
  for (const start of starts) {
    const ticks = trial(tuning, platforms, ph, e, inside(start));
    if (ticks < 0) return -1;
    cost = Math.max(cost, ticks);
  }
  return cost;
}
function verifiedEdges(
  sim: Tuning,
  platforms: readonly Platform[],
  ph: Physics,
  a: number,
  b: number,
): Edge[] {
  const found: Edge[] = [];
  for (const group of candidates(platforms, a, b)) {
    for (const c of group) {
      const cost = verify(sim, platforms, ph, c);
      if (cost >= 0) found.push({ ...c, cost });
    }
    if (found.length) break;
  }
  found.sort((p, q) => p.cost - q.cost || p.x - q.x);

  return found;
}
function shortestPaths(dist: number[][]) {
  const n = dist.length;
  for (let k = 0; k < n; k++)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const via = dist[i]![k]! + dist[k]![j]!;
        if (via < dist[i]![j]!) dist[i]![j] = via;
      }
}
function build(tuning: Tuning): NavGraph {
  const platforms = MAPS[tuning.map].platforms,
    ph = physics(tuning),
    sim: Tuning = {
      ...tuning,
      experiment: "movement",
      bomb: "off",
      powerUps: 0,
    },
    edges: Edge[] = [];
  for (let a = 0; a < platforms.length; a++)
    for (let b = 0; b < platforms.length; b++) {
      if (a === b) continue;
      const found = verifiedEdges(sim, platforms, ph, a, b);
      for (const e of found.slice(0, PER_PAIR))
        if (edges.length < MAX_EDGES) edges.push(e);
    }
  const out = platforms.map(() => [] as number[]),
    dist = platforms.map((_, i) =>
      platforms.map((__, j) => (i === j ? 0 : Infinity)),
    ),
    run = ph.run / S;
  edges.forEach((e, i) => {
    out[e.from]!.push(i);
    const [px, , width] = platforms[e.from]!,
      w = e.cost + Math.abs(e.x - (px + width / 2)) / run;
    if (w < dist[e.from]![e.to]!) dist[e.from]![e.to] = w;
  });
  shortestPaths(dist);
  return { edges, out, dist };
}
const graphs = new Map<string, NavGraph>();
/** The graph for a map and the movement tuning it is flown with; built once per peer. */
export function navGraph(t: Tuning): NavGraph {
  const key = JSON.stringify([
    t.map,
    t.speed,
    t.jump,
    t.gravity,
    t.air,
    t.pull,
    t.range,
    t.jumpMode,
    t.jumpPads,
    t.lifts,
    t.lowGravity,
  ]);
  let graph = graphs.get(key);
  if (!graph) {
    graph = build(t);
    if (graphs.size >= 16) graphs.clear();
    graphs.set(key, graph);
  }
  return graph;
}
/**
 * Builds, ahead of any fold, the graphs a room with this movement tuning can
 * reach from its menus: every map, with single and double jump. A build takes
 * 6–24 ms (bots.md), and left to first use it lands inside a fold or a
 * checkpoint decode. Only the per-peer cache changes: `navGraph` returns the
 * same graph either way.
 */
export function prewarmNav(t: Tuning): void {
  for (const map of Object.keys(MAPS) as Tuning["map"][])
    for (const jumpMode of ["single", "double"] as const)
      navGraph({ ...t, map, jumpMode });
}
/** The cheapest edge from ledge `here` at x (subunits) toward `goal`, or −1. */
export function nextEdge(
  graph: NavGraph,
  here: number,
  x: number,
  goal: number,
  ph: Physics,
): number {
  let best = -1,
    cost = Infinity;
  for (const i of graph.out[here] ?? []) {
    const e = graph.edges[i]!,
      c = Math.abs(x - e.x * S) / ph.run + e.cost + graph.dist[e.to]![goal]!;
    if (c < cost) {
      best = i;
      cost = c;
    }
  }
  return best;
}

export {
  FALL,
  DROP,
  JUMP,
  HOOK,
  TASK_HOOK,
  TASK_STRIKE,
  TASK_NONE,
  physics,
  chestOf,
  standingOn,
  landing,
  anchor,
  pilot,
  drive,
  walk,
  type Edge,
  type EdgeKind,
  type Physics,
  type Course,
  type NavGraph,
} from "./bot-pilot.js";
