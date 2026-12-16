import { neighbors } from "./map.js";
import { type BuildPlan, type Site } from "./ai-sites.js";

type PendingCell = [cost: number, rank: number, cell: number];
const before = (a: PendingCell, b: PendingCell) =>
  a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
function popCell(heap: PendingCell[]): PendingCell {
  const top = heap[0]!;
  const last = heap.pop()!;
  if (heap.length) {
    heap[0] = last;
    for (let i = 0; ;) {
      const l = 2 * i + 1,
        r = l + 1;
      let m = i;
      if (l < heap.length && before(heap[l]!, heap[m]!)) m = l;
      if (r < heap.length && before(heap[r]!, heap[m]!)) m = r;
      if (m === i) break;
      [heap[i], heap[m]] = [heap[m]!, heap[i]!];
      i = m;
    }
  }
  return top;
}
function pendingCells({ world, cellOrder }: BuildPlan) {
  // Cells pop in (cost, home order) order, as a sorted pending set would,
  // but from a binary heap keyed on a precomputed home rank.
  const rank = new Map(
    world.map.cells
      .map((_, cell) => cell)
      .sort(cellOrder)
      .map((cell, i) => [cell, i]),
  );
  const heap: PendingCell[] = [];
  const push = (cost: number, cell: number) => {
    heap.push([cost, rank.get(cell)!, cell]);
    for (let i = heap.length - 1; i > 0;) {
      const up = (i - 1) >> 1;
      if (!before(heap[i]!, heap[up]!)) break;
      [heap[i], heap[up]] = [heap[up]!, heap[i]!];
      i = up;
    }
  };
  const pop = () => popCell(heap);
  return { push, pop, heap };
}
function routeCosts(plan: BuildPlan) {
  const { playerId, world, enemy, threats } = plan;
  const { push, pop, heap } = pendingCells(plan);
  const costs = new Map<number, number>();
  const rivalCells = new Set(
    world.structures.filter((s) => s.ownerId !== playerId).map((s) => s.cell),
  );
  for (const s of enemy.filter((s) => s.kind === "brain")) {
    costs.set(s.cell, 0);
    push(0, s.cell);
  }
  const done = new Set<number>();
  while (heap.length) {
    const [cost, , cell] = pop();
    if (done.has(cell) || cost !== costs.get(cell)) continue;
    done.add(cell);
    // One movement step, six for each covering gun, twelve to clear an
    // occupied enemy cell. These are planning costs, never game damage.
    const crossing =
      1 + threats(cell).length * 6 + (rivalCells.has(cell) ? 12 : 0);
    for (const next of neighbors(world.map, cell)) {
      if (world.map.cells[next]?.terrain !== "open") continue;
      const through = cost + crossing;
      if (through < (costs.get(next) ?? Infinity)) {
        costs.set(next, through);
        push(through, next);
      }
    }
  }
  return costs;
}
// After repeated losses, seek a safer approach instead of indefinitely
// adding guns to the same front. A route may start with a sideways step,
// so distance to the brain alone cannot choose the next conduit.
export function flankSite(plan: BuildPlan): Site | undefined {
  const { player, own, sites, eligible, threats, cellOrder } = plan;
  if (player.statistics.sitesLost < 2 && player.statistics.lost < 8) return;
  const costs = routeCosts(plan);
  const best = Math.min(...own.map((s) => costs.get(s.cell) ?? Infinity));
  const flanks = sites.filter(
    (cell) =>
      eligible("neuron", cell) &&
      !threats(cell).length &&
      (costs.get(cell) ?? Infinity) < best,
  );
  flanks.sort(
    (a, b) =>
      (costs.get(a) ?? Infinity) - (costs.get(b) ?? Infinity) ||
      cellOrder(a, b),
  );
  if (flanks[0] !== undefined) return { kind: "neuron", cell: flanks[0] };
}
