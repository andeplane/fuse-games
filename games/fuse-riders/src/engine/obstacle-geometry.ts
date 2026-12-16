/** Contact and rebound against the complete rectangular or circular shape of arena scenery. */
import type { Obstacle, ObstacleKind } from "./arena-map.js";
import {
  pointSegmentDistanceSquared,
  segmentCrossesBounds,
  type Point,
  type Segment,
} from "./geometry.js";

export interface ObstacleSegment extends Segment {
  /** Surface radius: zero for a wall, rock radius for a point circle. */
  radius: number;
}

/**
 * Every collision path uses the same complete rectangle or circle footprint. There is no shrink factor: the kinds that
 * once stood inside a smaller hitbox than they drew (cactus, tree, bush) are gone, and a piece is now met where it is.
 */
export const OBSTACLE_HIT_SHAPES: Record<ObstacleKind, { round: boolean }> = {
  rock: { round: true },
  crate: { round: false },
  building: { round: false },
  pyramid: { round: false },
  wall: { round: false },
  train: { round: false },
};
export interface ObstacleHitbox extends Obstacle {
  round: boolean;
}
export function obstacleHitbox(obstacle: Obstacle): ObstacleHitbox {
  return { ...obstacle, round: obstacle.kind === "rock" };
}
export const hitboxBlocksPath = obstacleBlocksPath;
export const hitboxBounceNormal = obstacleBounceNormal;

/** Shell surfaces: four radius-zero walls, or a point expanded to the rock radius. */
export function obstacleEdges(obstacle: Obstacle): ObstacleSegment[] {
  if (obstacle.kind === "rock")
    return [
      {
        x1: obstacle.x,
        y1: obstacle.y,
        x2: obstacle.x,
        y2: obstacle.y,
        radius: obstacle.halfWidth,
      },
    ];
  const minX = obstacle.x - obstacle.halfWidth,
    maxX = obstacle.x + obstacle.halfWidth;
  const minY = obstacle.y - obstacle.halfHeight,
    maxY = obstacle.y + obstacle.halfHeight;
  return [
    { x1: minX, y1: minY, x2: maxX, y2: minY, radius: 0 },
    { x1: maxX, y1: minY, x2: maxX, y2: maxY, radius: 0 },
    { x1: maxX, y1: maxY, x2: minX, y2: maxY, radius: 0 },
    { x1: minX, y1: maxY, x2: minX, y2: minY, radius: 0 },
  ];
}

/** Whether a swept point of the given radius touches the obstacle anywhere along the step. */
export function obstacleBlocksPath(
  obstacle: Obstacle,
  path: Segment,
  radius: number,
): boolean {
  return segmentObstacleDistanceSquared(obstacle, path) <= radius * radius;
}

/** Whether a disk overlaps the obstacle: blast destruction, and clearance for anything spawned on the board. */
export function obstacleTouchesCircle(
  obstacle: Obstacle,
  center: Point,
  radius: number,
): boolean {
  return obstacleDistanceSquared(obstacle, center) <= radius * radius;
}

/**
 * Outward unit normal of the surface nearest a point, for whatever bounces off scenery rather than dying on it.
 * Past a corner the diagonal is the true normal, which is what keeps a bounce off a corner from facing a flat side.
 */
export function obstacleBounceNormal(
  obstacle: Obstacle,
  { x, y }: Point,
): { nx: number; ny: number } {
  const dx = x - obstacle.x,
    dy = y - obstacle.y;
  if (obstacle.kind === "rock") {
    const length = Math.sqrt(dx * dx + dy * dy);
    return length > 0 ? { nx: dx / length, ny: dy / length } : { nx: 1, ny: 0 };
  }
  const outX = Math.abs(dx) - obstacle.halfWidth,
    outY = Math.abs(dy) - obstacle.halfHeight;
  if (outX > 0 && outY > 0) {
    const length = Math.sqrt(outX * outX + outY * outY);
    return {
      nx: (Math.sign(dx) * outX) / length,
      ny: (Math.sign(dy) * outY) / length,
    };
  }
  return outX > outY
    ? { nx: Math.sign(dx) || 1, ny: 0 }
    : { nx: 0, ny: Math.sign(dy) || 1 };
}

export function obstacleDistanceSquared(
  obstacle: Obstacle,
  { x, y }: Point,
): number {
  if (obstacle.kind === "rock") {
    const dx = x - obstacle.x,
      dy = y - obstacle.y;
    const gap = Math.max(0, Math.sqrt(dx * dx + dy * dy) - obstacle.halfWidth);
    return gap * gap;
  }
  const dx = Math.max(Math.abs(x - obstacle.x) - obstacle.halfWidth, 0);
  const dy = Math.max(Math.abs(y - obstacle.y) - obstacle.halfHeight, 0);
  return dx * dx + dy * dy;
}

/**
 * Both shapes are convex, so the closest pair sits either on an endpoint of the segment or on a corner of the
 * rectangle — unless they cross, which the clip below settles first.
 */
export function segmentObstacleDistanceSquared(
  obstacle: Obstacle,
  path: Segment,
): number {
  if (obstacle.kind === "rock") {
    const distance = Math.sqrt(pointSegmentDistanceSquared(obstacle, path, 0));
    const gap = Math.max(0, distance - obstacle.halfWidth);
    return gap * gap;
  }
  const minX = obstacle.x - obstacle.halfWidth,
    maxX = obstacle.x + obstacle.halfWidth;
  const minY = obstacle.y - obstacle.halfHeight,
    maxY = obstacle.y + obstacle.halfHeight;
  if (segmentCrossesBounds(path, { minX, minY, maxX, maxY })) return 0;
  const { x1, y1, x2, y2 } = path;
  let best = Math.min(
    obstacleDistanceSquared(obstacle, { x: x1, y: y1 }),
    obstacleDistanceSquared(obstacle, { x: x2, y: y2 }),
  );
  for (const [cx, cy] of [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ] as const) {
    best = Math.min(
      best,
      pointSegmentDistanceSquared({ x: cx, y: cy }, path, 0),
    );
  }
  return best;
}
