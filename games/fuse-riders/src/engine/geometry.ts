/** Plane geometry the simulation shares. Basic arithmetic only, so every replica agrees to the bit. */

/** Slack for contact and intersection tests: below this two lengths are the same length. */
export const EPSILON = 1e-9;

export function normalizeAngle(angle: number): number {
  const tau = Math.PI * 2;
  return ((angle % tau) + tau) % tau;
}

export function square(value: number): number {
  return value * value;
}

/** Earliest contact of a swept prefix. Fixed iterations keep replay deterministic;
 * 32 subdivisions locate contact to much less than a pixel without advancing physics.
 * `through` may already be an earlier hit against another segment.
 */
export function firstContactTime(
  touchesPrefix: (time: number) => boolean,
  through = 1,
): number {
  if (!touchesPrefix(through)) return through;
  if (touchesPrefix(0)) return 0;
  let before = 0;
  let contact = through;
  for (let iteration = 0; iteration < 32; iteration++) {
    const middle = (before + contact) / 2;
    if (touchesPrefix(middle)) contact = middle;
    else before = middle;
  }
  return contact;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function segmentDistanceSquared(
  first: Segment,
  second: Segment,
): number {
  if (segmentsIntersect(first, second)) return 0;
  return Math.min(
    pointSegmentDistanceSquared({ x: first.x1, y: first.y1 }, second),
    pointSegmentDistanceSquared({ x: first.x2, y: first.y2 }, second),
    pointSegmentDistanceSquared({ x: second.x1, y: second.y1 }, first),
    pointSegmentDistanceSquared({ x: second.x2, y: second.y2 }, first),
  );
}

/** Arena generation can pass zero to keep projections onto arbitrarily short segments. */
export function pointSegmentDistanceSquared(
  { x: px, y: py }: Point,
  { x1: ax, y1: ay, x2: bx, y2: by }: Segment,
  minimumLengthSquared: 0 | typeof EPSILON = EPSILON,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared <= minimumLengthSquared)
    return square(px - ax) + square(py - ay);
  const t = Math.max(
    0,
    Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared),
  );
  return square(px - (ax + t * dx)) + square(py - (ay + t * dy));
}

function sidesOf(line: Segment, other: Segment) {
  return {
    start: orientation(line, { x: other.x1, y: other.y1 }),
    end: orientation(line, { x: other.x2, y: other.y2 }),
  };
}

function oppositeSides({ start, end }: ReturnType<typeof sidesOf>): boolean {
  return (
    (start > EPSILON && end < -EPSILON) || (start < -EPSILON && end > EPSILON)
  );
}

function touchesEndpoint(
  line: Segment,
  other: Segment,
  { start, end }: ReturnType<typeof sidesOf>,
) {
  return (
    (Math.abs(start) <= EPSILON &&
      onSegment(line, { x: other.x1, y: other.y1 })) ||
    (Math.abs(end) <= EPSILON && onSegment(line, { x: other.x2, y: other.y2 }))
  );
}

export function segmentsIntersect(first: Segment, second: Segment): boolean {
  const onFirst = sidesOf(first, second),
    onSecond = sidesOf(second, first);
  return (
    (oppositeSides(onFirst) && oppositeSides(onSecond)) ||
    touchesEndpoint(first, second, onFirst) ||
    touchesEndpoint(second, first, onSecond)
  );
}

export function orientation(
  { x1, y1, x2, y2 }: Segment,
  { x, y }: Point,
): number {
  return (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1);
}

export function onSegment(
  { x1, y1, x2, y2 }: Segment,
  { x, y }: Point,
): boolean {
  return (
    x >= Math.min(x1, x2) - EPSILON &&
    x <= Math.max(x1, x2) + EPSILON &&
    y >= Math.min(y1, y2) - EPSILON &&
    y <= Math.max(y1, y2) + EPSILON
  );
}

/** Liang-Barsky: the segment survives clipping against all four slabs exactly when it meets the rectangle. */
export function segmentCrossesBounds(
  { x1, y1, x2, y2 }: Segment,
  { minX, minY, maxX, maxY }: Bounds,
): boolean {
  const dx = x2 - x1,
    dy = y2 - y1;
  const edges: readonly (readonly [number, number])[] = [
    [-dx, x1 - minX],
    [dx, maxX - x1],
    [-dy, y1 - minY],
    [dy, maxY - y1],
  ];
  let enter = 0,
    leave = 1;
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const crossing = q / p;
    if (p < 0) enter = Math.max(enter, crossing);
    else leave = Math.min(leave, crossing);
    if (enter > leave) return false;
  }
  return true;
}
