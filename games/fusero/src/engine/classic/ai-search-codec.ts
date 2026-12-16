/** Compact native AI path search checkpoints, including partially explored graphs. */
import {
  MAX_AI_AREAS,
  AI_CLEARANCE,
  areaScore,
  sameScore,
  type AiSearch,
  type AiArea,
} from "./ai-path.js";
import type { AiPoint } from "./ai-geometry.js";
import {
  integer,
  record,
  keys,
  point,
  points,
  tuple,
} from "./ai-checkpoint-values.js";
export function encodeSearch(search: AiSearch): unknown {
  return {
    start: tuple(search.start),
    target: tuple(search.target),
    areas: search.areas.map((area) => [
      area.rect.x1,
      area.rect.y1,
      area.rect.x2,
      area.rect.y2,
      area.parent,
      area.distance,
    ]),
    frontier: [...search.frontier],
    status: search.status,
    result: search.result.map(tuple),
    initialized: search.initialized,
    pendingRestart: search.pendingRestart,
    nextExpansionMs: search.nextExpansionMs,
  };
}
type SearchBounds = { width: number; height: number };

function decodeAreas(values: unknown[], { width, height }: SearchBounds) {
  const areas: AiArea[] = [];
  for (const value of values) {
    if (!Array.isArray(value) || value.length !== 6) return;
    const [x1, y1, x2, y2, parent, distance] = value;
    if (
      !integer(x1, 0, width - 1) ||
      !integer(y1, 0, height - 1) ||
      !integer(x2, x1 + AI_CLEARANCE, width - 1) ||
      !integer(y2, y1 + AI_CLEARANCE, height - 1) ||
      !(parent === null || integer(parent, 0, values.length - 1)) ||
      parent === areas.length ||
      typeof distance !== "number" ||
      !Number.isFinite(distance) ||
      distance < 0 ||
      distance > 1e12
    )
      return;
    areas.push({ rect: { x1, y1, x2, y2 }, parent, distance });
  }
  return areas;
}

function acyclic(areas: AiArea[]) {
  // Parent links may point to newer areas after relaxation; check acyclicity without recursive stack growth.
  const finished = new Uint8Array(areas.length);
  for (let i = 0; i < areas.length; i++) {
    if (finished[i]) continue;
    const chain: number[] = [],
      seen = new Set<number>();
    for (
      let cursor: number | null = i;
      cursor !== null && !finished[cursor];
      cursor = areas[cursor]!.parent
    ) {
      if (seen.has(cursor)) return false;
      seen.add(cursor);
      chain.push(cursor);
    }
    for (const index of chain) finished[index] = 1;
  }
  return true;
}

function decodeFrontier(pending: unknown[], areas: AiArea[], target: AiPoint) {
  const frontier: number[] = [],
    ids = new Set<number>();
  for (const value of pending) {
    if (!integer(value, 0, areas.length - 1) || ids.has(value)) return;
    ids.add(value);
    frontier.push(value);
  }
  let previousScore: number | undefined;
  for (const index of frontier) {
    const area = areas[index]!;
    const score = areaScore(area, target);
    if (
      previousScore !== undefined &&
      (score < previousScore || sameScore(score, previousScore))
    )
      return;
    previousScore = score;
  }
  return frontier;
}

function searchTiming(
  {
    status,
    initialized,
    pendingRestart,
    nextExpansionMs,
  }: Record<string, unknown>,
  now: number,
) {
  if (
    typeof initialized !== "boolean" ||
    typeof pendingRestart !== "boolean" ||
    (pendingRestart && (initialized || status !== "searching")) ||
    // Snapshots are captured after the outer clock advances 10ms. Active work
    // was drained through the preceding frame, so at most 9ms can be overdue.
    !integer(
      nextExpansionMs,
      status === "searching" ? Math.max(0, now - 9) : 0,
      now + 100,
    ) ||
    (status !== "idle" &&
      status !== "searching" &&
      status !== "found" &&
      status !== "failed")
  )
    return;
  return { status, initialized, pendingRestart, nextExpansionMs } as const;
}

function decodeSearchHeader(raw: Record<string, unknown>) {
  const start = point(raw.start),
    target = point(raw.target),
    result = points(raw.result);
  const { areas: values, frontier: pending } = raw;
  if (
    !start ||
    !target ||
    !result ||
    ![start.x, start.y, target.x, target.y].every(Number.isInteger) ||
    !Array.isArray(values) ||
    values.length > MAX_AI_AREAS ||
    !Array.isArray(pending) ||
    pending.length > values.length
  )
    return;
  return { start, target, result, values, pending };
}

function validProgress(
  {
    result,
    values,
    pending,
  }: NonNullable<ReturnType<typeof decodeSearchHeader>>,
  {
    status,
    initialized,
    nextExpansionMs,
  }: NonNullable<ReturnType<typeof searchTiming>>,
) {
  if (
    (status === "found" ? !result.length : result.length !== 0) ||
    (!initialized && (values.length !== 0 || pending.length !== 0)) ||
    (status === "idle" &&
      (initialized ||
        values.length ||
        pending.length ||
        result.length ||
        nextExpansionMs !== 0))
  )
    return false;
  return true;
}

export function decodeSearch(
  raw: unknown,
  now: number,
  bounds: SearchBounds,
): AiSearch | undefined {
  if (
    !record(raw) ||
    !keys(raw, [
      "start",
      "target",
      "areas",
      "frontier",
      "status",
      "result",
      "initialized",
      "pendingRestart",
      "nextExpansionMs",
    ])
  )
    return;
  const header = decodeSearchHeader(raw);
  if (!header) return;
  const timing = searchTiming(raw, now);
  if (!timing || !validProgress(header, timing)) return;
  const { start, target, result, values, pending } = header;
  const { status, initialized, pendingRestart, nextExpansionMs } = timing;
  const areas = decodeAreas(values, bounds);
  if (!areas || !acyclic(areas)) return;
  const frontier = decodeFrontier(pending, areas, target);
  if (!frontier) return;
  return {
    start,
    target,
    areas,
    frontier,
    status,
    result,
    initialized,
    pendingRestart,
    nextExpansionMs,
  };
}
