import type { Court } from "./court.js";
import { abs, div } from "./math.js";
import * as T from "./tuning.js";
import { benched, type Blob, type World } from "./world.js";

/** The top of a blob's head above its feet, px, as squashed now. */
export const headTop = (blob: Blob): number =>
  T.HEAD_UP[blob.frame]! + (T.HEAD_HIT / T.BU - T.BALL_RADIUS);

/**
 * Two teammates are solid to each other. Overlapping side by side, they are pushed apart evenly, as far as the side's
 * limits allow, so a blob running into a standing one shoves it at half speed and two pushing each other stand still.
 * A blob whose feet are above the other's head passes over it; one coming down onto the head, its centre within
 * `STACK_REACH` of the other's, lands and stands there (`Blob.on`); further out it slides off the side. A blob and
 * the one it stands on do not push each other. Blobs on opposite sides never meet: the net keeps them 80 px apart.
 */
export function separate(
  blobs: readonly Blob[],
  i: number,
  j: number,
  court: Court,
): void {
  const a = blobs[i]!,
    b = blobs[j]!;
  if (a.on === j || b.on === i) return;
  const gap = 2 * T.BLOB_HALF - abs(b.x - a.x);
  if (gap <= 0 || a.side !== b.side) return;
  const [low, high, lowSlot] = a.y <= b.y ? [a, b, i] : [b, a, j];
  const top = low.y + headTop(low) * T.HU,
    over = top - high.y;
  if (over <= 0) return;
  // Coming down onto the head from above (its feet were over the head a step ago, give or take `STACK_SINK`).
  if (
    high.air &&
    high.vy <= low.vy &&
    over <= low.vy - high.vy + T.STACK_SINK &&
    abs(high.x - low.x) <= T.STACK_REACH
  ) {
    high.on = lowSlot;
    high.air = false;
    high.y = top;
    high.vy = low.vy;
    high.frame = 0;
    high.dir = 1;
    if (low.frame === 0 && low.dir === 0) low.dir = 1;
    return;
  }
  pushApart(
    a,
    b,
    gap,
    court,
    high.y > low.y && high.vy <= low.vy ? high : undefined,
  );
}

function pushApart(
  a: Blob,
  b: Blob,
  gap: number,
  court: Court,
  sliding: Blob | undefined,
): void {
  // Worked in the side's own frame (from its wall towards the net), so both sides of the court play alike: the blob
  // nearer the wall, or level, the lower slot (passed first), goes towards the wall and takes the smaller half.
  const side = a.side,
    sign = side === 0 ? 1 : -1;
  const at = (blob: Blob) => sign * blob.x;
  const [outer, inner] = at(b) < at(a) ? [b, a] : [a, b];
  const wall = side === 0 ? court.blobMin[0] : -court.blobMax[1],
    limit = side === 0 ? court.blobMax[0] : -court.blobMin[1];
  // A blob coming down past the edge of a head slides off it without shoving the one below: it takes the whole push.
  const share = sliding ? (outer === sliding ? gap : 0) : div(gap, 2);
  let o = at(outer) - share,
    i2 = at(inner) + gap - share;
  if (o < wall) {
    i2 += wall - o;
    o = wall;
  }
  if (i2 > limit) {
    o -= i2 - limit;
    i2 = limit;
  }
  outer.x = sign * o;
  inner.x = sign * i2;
}

/**
 * Blobs standing on a teammate go where it went this step (`before` is every blob's x as the step began): carried
 * sideways by as much as it moved or was pushed, feet on its head, at its vertical speed. Lowest first, so a blob on a
 * blob on a blob follows the whole tower. Only a blob that already stood there as the step began is carried. One
 * whose centre is then more than `STACK_REACH` from the head's falls off, keeping the speed it was carried at.
 */
export function carry(
  blobs: readonly Blob[],
  before: readonly number[],
  rode: readonly number[],
  court: Court,
): void {
  const riders = [...blobs.keys()]
    .filter((slot) => blobs[slot]!.on !== -1)
    .sort((p, q) => blobs[p]!.y - blobs[q]!.y || p - q);
  for (const slot of riders) {
    const rider = blobs[slot]!,
      base = blobs[rider.on]!;
    if (rode[slot] === rider.on)
      rider.x = Math.min(
        Math.max(
          rider.x + base.x - before[rider.on]!,
          court.blobMin[rider.side],
        ),
        court.blobMax[rider.side],
      );
    rider.y = Math.min(base.y + headTop(base) * T.HU, T.BLOB_CEILING);
    rider.vy = base.vy;
    if (abs(rider.x - base.x) > T.STACK_REACH) {
      rider.on = -1;
      rider.air = true;
    }
  }
}

/** Three a side, the teammates (slots two apart on a side) pushed apart: neighbours, then the outer pair. */
const TRIPLE_PAIRS = [
  [0, 2],
  [1, 3],
  [2, 4],
  [3, 5],
  [0, 4],
  [1, 5],
] as const;

export function separateTeammates(world: World, court: Court): void {
  const blobs = world.blobs;
  // Teammates after both have moved: two a side, slots two apart; three a side, every pair of a side, nearest first;
  // three teams of two, the two on each side.
  if (world.format === "2v2")
    for (let slot = 0; slot + 2 < blobs.length; slot++)
      separate(blobs, slot, slot + 2, court);
  else if (world.format === "3v3")
    // Twice over: a push on one pair can shove a blob into the third.
    for (let pass = 0; pass < 2; pass++)
      for (const [a, b] of TRIPLE_PAIRS) separate(blobs, a, b, court);
  else if (world.format === "2v2v2")
    for (const side of [0, 1] as const) {
      const [a, b] = [...blobs.keys()].filter(
        (slot) => blobs[slot]!.side === side && !benched(world, slot),
      );
      if (a !== undefined && b !== undefined) separate(blobs, a, b, court);
    }
}
