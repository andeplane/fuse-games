import type { Movement, TickContext } from "../context.js";
import {
  EPSILON,
  firstContactTime,
  segmentDistanceSquared,
  square,
} from "../../geometry.js";
import { NO_WRAP } from "../../wrap.js";
import {
  RIDER_CONTACT_RADIUS,
  RIDER_OBSTACLE_RADIUS,
  RIDER_RADIUS,
  SELF_TRAIL_GRACE_TICKS,
  TRAIL_WIDTH,
  gravityCoreRadius,
} from "../../tuning.js";
import {
  hitboxBlocksPath,
  obstacleHitbox,
  type ObstacleHitbox,
} from "../../arena-map.js";
import { isHazardImmune } from "../../effects.js";
import { markCause, markShot } from "../marks.js";
import { movementImages, wallReach } from "../field.js";
import { segmentIntersectsDisk } from "../../blast-geometry.js";
import { sortedObstacles, sortedPlayers } from "../../state.js";

function riderSweep({ hazardContactTimes }: TickContext, movement: Movement) {
  // Where the step stands at `time`. The whole step ends exactly where it ends, as the full-step tests always did.
  const atX = (time: number): number =>
    time === 1
      ? movement.x
      : movement.oldX + (movement.x - movement.oldX) * time;
  const atY = (time: number): number =>
    time === 1
      ? movement.y
      : movement.oldY + (movement.y - movement.oldY) * time;
  // The earliest moment this step meets a blast, the boundary or a core; `touches` holds for every prefix from it on.
  const meetHazard = (touches: (time: number) => boolean): void => {
    const previous = hazardContactTimes.get(movement.player.id) ?? 1;
    if (touches(previous))
      hazardContactTimes.set(
        movement.player.id,
        firstContactTime(touches, previous),
      );
  };
  return { movement, atX, atY, meetHazard };
}
type Sweep = ReturnType<typeof riderSweep>;

function detectBlasts(
  ctx: TickContext,
  { movement, atX, atY, meetHazard }: Sweep,
) {
  const {
    open,
    state,
    causes,
    causeOwners,
    shotSources,
    fuseBlasts: newBlasts,
  } = ctx;
  const blastImages = open
    ? movementImages(state, movement, RIDER_RADIUS)
    : NO_WRAP;
  for (const blast of newBlasts) {
    const touches = (time: number): boolean =>
      blastImages.some(({ dx, dy }) =>
        segmentIntersectsDisk(
          movement.oldX + dx,
          movement.oldY + dy,
          atX(time) + dx,
          atY(time) + dy,
          blast.circle,
          RIDER_RADIUS,
        ),
      );
    if (!isHazardImmune(movement.player, state.tick) && touches(1)) {
      meetHazard(touches);
      markCause(
        causes,
        causeOwners,
        movement.player.id,
        "explosion",
        blast.ownerId,
      );
      markShot(shotSources, movement.player.id, blast.bombId, blast.shot);
    }
  }
}

function detectBoundary(
  ctx: TickContext,
  { movement, atX, atY, meetHazard }: Sweep,
) {
  const { open, state, causes, causeOwners } = ctx;
  const reach = wallReach(state);
  const left = state.boundaryInset + reach;
  const right = state.width - state.boundaryInset - reach;
  const top = state.boundaryInset + reach;
  const bottom = state.height - state.boundaryInset - reach;
  const outside = (time: number): boolean => {
    const x = atX(time),
      y = atY(time);
    return x < left || x > right || y < top || y > bottom;
  };
  if (!open && !isHazardImmune(movement.player, state.tick) && outside(1)) {
    meetHazard(outside);
    markCause(causes, causeOwners, movement.player.id, "wall");
  }
}

function detectGravity(
  ctx: TickContext,
  { movement, atX, atY, meetHazard }: Sweep,
) {
  const { state, causes, causeOwners } = ctx;
  const inCore = (time: number): boolean =>
    state.gravityFields.some((field) =>
      segmentIntersectsDisk(
        movement.oldX,
        movement.oldY,
        atX(time),
        atY(time),
        { x: field.x, y: field.y, radius: gravityCoreRadius(field.radius) },
      ),
    );
  if (!isHazardImmune(movement.player, state.tick) && inCore(1)) {
    meetHazard(inCore);
    markCause(causes, causeOwners, movement.player.id, "wall");
  }
}

function contactScenery(
  ctx: TickContext,
  movement: Movement,
  obstacle: ObstacleHitbox,
  { dx, dy }: { dx: number; dy: number },
) {
  const { sceneryBefore, obstacleContactTimes, obstaclesReached } = ctx;
  const piece =
    dx === 0 && dy === 0
      ? obstacle
      : { ...obstacle, x: obstacle.x - dx, y: obstacle.y - dy };
  // Scenery that moved this tick is met in its own frame: the step is taken against the piece where it stood
  // before, less the piece's own step over the same time, so a car that sweeps across the rider's path during
  // the tick is met as surely as one standing on it at the end. Standing scenery has no step and is met as is.
  const before = sceneryBefore.get(obstacle.id);
  const stoodIn = before
    ? { ...piece, x: before.x - dx, y: before.y - dy }
    : piece;
  const sweepX = before ? obstacle.x - before.x : 0,
    sweepY = before ? obstacle.y - before.y : 0;
  const touches = (time: number): boolean =>
    hitboxBlocksPath(
      stoodIn,
      movement.oldX,
      movement.oldY,
      movement.oldX + (movement.x - movement.oldX - sweepX) * time,
      movement.oldY + (movement.y - movement.oldY - sweepY) * time,
      RIDER_OBSTACLE_RADIUS,
    );
  const previous = obstacleContactTimes.get(movement.player.id) ?? 1;
  // Only immunity — a Star, shield grace, portal grace — can carry a rider into scenery, and it can lapse in
  // there. A rider that starts its step already overlapping an obstacle is let out of that one rather than
  // killed on the spot by a rock it had every right to be inside; any other obstacle is as solid as ever.
  // Scenery that moved this tick is judged where it stood before its step: a train that has just rolled onto
  // where the rider stands is not something the rider was ever inside of.
  if (
    !touches(previous) ||
    hitboxBlocksPath(
      stoodIn,
      movement.oldX,
      movement.oldY,
      movement.oldX,
      movement.oldY,
      RIDER_OBSTACLE_RADIUS,
    )
  )
    return;
  obstacleContactTimes.set(
    movement.player.id,
    firstContactTime(touches, previous),
  );
  obstaclesReached.set(movement.player.id, piece);
}

function detectScenery(
  ctx: TickContext,
  movement: Movement,
  obstacleHitboxes: ObstacleHitbox[],
) {
  const { state, open } = ctx;
  // Obstacles are solid the way the boundary is, and kill under the same cause. A hazard-immune rider passes
  // through untouched rather than bouncing: there is a far side to arrive at, unlike the arena wall.
  // Only the contact time is recorded here; the cause is decided below, once the trail and rider contacts of
  // this tick are known and can be compared against it.
  // A step that reaches past an open edge also meets the scenery just beyond it, which the state holds on the far
  // side: each piece is tested where the step's own frame puts it, and that image is what a shield turns away from.
  const sceneryImages = open
    ? movementImages(state, movement, RIDER_OBSTACLE_RADIUS)
    : NO_WRAP;
  for (const obstacle of obstacleHitboxes) {
    if (isHazardImmune(movement.player, state.tick)) break;
    for (const image of sceneryImages)
      contactScenery(ctx, movement, obstacle, image);
  }
}

function detectTrails(ctx: TickContext, movement: Movement) {
  const { open, state, causes, causeOwners, trailContactTimes, trailHits } =
    ctx;

  // A step that reaches past an open edge is also tested from the far side, where the trails it is about to meet are.
  const images = open
    ? movementImages(state, movement, RIDER_CONTACT_RADIUS + TRAIL_WIDTH / 2)
    : NO_WRAP;
  for (const owner of sortedPlayers(state)) {
    if (isHazardImmune(movement.player, state.tick)) break;
    for (const trail of owner.trail) {
      if (
        owner.id === movement.player.id &&
        trail.createdTick > state.tick - SELF_TRAIL_GRACE_TICKS
      )
        continue;
      for (const { dx, dy } of images) {
        const fromX = movement.oldX + dx,
          fromY = movement.oldY + dy,
          toX = movement.x + dx,
          toY = movement.y + dy;
        if (
          segmentDistanceSquared(
            fromX,
            fromY,
            toX,
            toY,
            trail.x1,
            trail.y1,
            trail.x2,
            trail.y2,
          ) >
          square(RIDER_CONTACT_RADIUS + TRAIL_WIDTH / 2) + EPSILON
        )
          continue;
        markCause(causes, causeOwners, movement.player.id, "trail", owner.id);
        const previous = trailContactTimes.get(movement.player.id) ?? 1;
        const time = firstContactTime(
          (time) =>
            segmentDistanceSquared(
              fromX,
              fromY,
              fromX + (toX - fromX) * time,
              fromY + (toY - fromY) * time,
              trail.x1,
              trail.y1,
              trail.x2,
              trail.y2,
            ) <=
            square(RIDER_CONTACT_RADIUS + TRAIL_WIDTH / 2) + EPSILON,
          previous,
        );
        trailContactTimes.set(movement.player.id, time);
        if (!trailHits.has(movement.player.id))
          trailHits.set(movement.player.id, {
            ownerId: owner.id,
            age: state.tick - trail.createdTick,
          });
      }
    }
  }
}

/**
 * Each rider's step against everything that stands still: this tick's fuse blasts, the walls, a black hole's core,
 * scenery and every trail. Causes are marked and the moment of first contact kept; the winning cause is settled later,
 * so the order of these tests decides nothing but the order owners are listed in.
 */
export function detectHazards(ctx: TickContext): void {
  const { state, movements } = ctx;
  // Id order: each contact bisection starts from the one before it, and the last to shorten it is what a shield
  // turns away from, so the order obstacles are visited in is part of the outcome.
  const obstacleHitboxes = sortedObstacles(state).map(obstacleHitbox);
  for (const movement of movements.values()) {
    const sweep = riderSweep(ctx, movement);
    detectBlasts(ctx, sweep);
    detectBoundary(ctx, sweep);
    detectGravity(ctx, sweep);
    detectScenery(ctx, movement, obstacleHitboxes);
    detectTrails(ctx, movement);
  }
}
