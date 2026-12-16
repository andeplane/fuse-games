import { hypot2 } from "./deterministic-math.js";
import {
  RIDER_RADIUS,
  gravityCoreRadius,
  SELF_TRAIL_GRACE_TICKS,
  TRAIL_WIDTH,
  TICK_HZ,
  OVERTIME_START_TICK,
  overtimeInsetPerTick,
  segmentDistanceSquared,
  type GameState,
  type PlayerState,
} from "./game.js";
import { obstacleBlocksPath } from "./arena-map.js";
import type { TrailSegment } from "./primitives.js";
import type { RiderPose } from "./rider-motion.js";
import {
  SAFETY_MARGIN,
  TRAIL_CLEARANCE,
  TRAIL_SCORE_REACH,
  SCORE_CLEARANCE_CAP,
  forecast,
  predictStep,
  distanceToSegmentSquared,
  squared,
  type Forecast,
} from "./bot-forecast.js";

export const BOT_LOOKAHEAD_TICKS = 32;
interface SteeringPlan {
  direction: number;
  turnTicks: number;
}
const TURN_DURATIONS = [2, 4, 8, 12, 16, 24, BOT_LOOKAHEAD_TICKS] as const;
type Target = { x: number; y: number } | undefined;

function plansFor(random: number, lookahead: number): SteeringPlan[] {
  const directions = random < 0.5 ? [-1, 1] : [1, -1];
  return [
    { direction: 0, turnTicks: 0 },
    ...directions.flatMap((direction) =>
      TURN_DURATIONS.filter((turnTicks) => turnTicks <= lookahead).map(
        (turnTicks) => ({ direction, turnTicks }),
      ),
    ),
  ];
}

function wallClearance(
  { game, open }: Forecast,
  { x, y }: RiderPose,
  future: number,
): number {
  const elapsed = game.tick - (game.roundStartedTick ?? game.tick);
  const inset =
    game.boundaryInset +
    (Math.max(0, elapsed + future - OVERTIME_START_TICK) -
      Math.max(0, elapsed - OVERTIME_START_TICK)) *
      overtimeInsetPerTick(game);
  // Open edges stay open for as long as this plan looks: the walls only come in with overtime, and then from the
  // very edge, where the inset above already has them.
  return open && inset <= 0
    ? Infinity
    : Math.min(
        x - inset,
        game.width - inset - x,
        y - inset,
        game.height - inset - y,
      ) - RIDER_RADIUS;
}

type Prediction = ReturnType<typeof predictStep>;
/** Broad phase at the endpoint, then the exact distance between swept segments. */
function sweptHit(
  { trail: step, distance }: Prediction,
  other: TrailSegment,
  radius: number,
  endpointDistance: number,
) {
  return (
    endpointDistance <= squared(radius + distance) &&
    segmentDistanceSquared(
      step.x1,
      step.y1,
      step.x2,
      step.y2,
      other.x1,
      other.y1,
      other.x2,
      other.y2,
    ) <= squared(radius)
  );
}

function crossesOpponent(
  { path, straight }: Forecast["enemyPaths"][number],
  prediction: Prediction,
  hitsTrail: (trail: TrailSegment) => boolean,
) {
  const { future, trail: step } = prediction;
  const head = path[future - 1]!;
  if (
    sweptHit(
      prediction,
      head,
      RIDER_RADIUS * 2 + SAFETY_MARGIN,
      distanceToSegmentSquared(step.x2, step.y2, head),
    )
  )
    return true;
  // Collinear predicted segments form one exact trail, even across a Nitro expiring.
  if (straight)
    return (
      future > 1 &&
      hitsTrail({
        ...head,
        x1: path[0]!.x1,
        y1: path[0]!.y1,
        x2: head.x1,
        y2: head.y1,
      })
    );
  for (let index = 0; index < future - 1; index++)
    if (hitsTrail(path[index]!)) return true;
  return false;
}

/** Only a swept collision stops a plan. Surviving steps score their nearest endpoint clearance. */
function trailClearance(
  { grid, enemyPaths }: Forecast,
  prediction: Prediction,
  ownPath: TrailSegment[],
): number | undefined {
  const { trail: step, future, distance } = prediction;
  const { x2: x, y2: y, createdTick: tick } = step;
  let trailDistanceSquared = Infinity;
  const hitsTrail = (trail: TrailSegment) => {
    const endpointDistance = distanceToSegmentSquared(x, y, trail);
    trailDistanceSquared = Math.min(trailDistanceSquared, endpointDistance);
    // Only nearby endpoints need the exact swept test. The extra step distance
    // prevents tunnelling past short segments between prediction samples.
    return sweptHit(prediction, trail, TRAIL_CLEARANCE, endpointDistance);
  };
  // A trail further from this step than a hit or a scored clearance reaches cannot decide it, so the step reads
  // only the grid cells within that distance.
  if (
    grid.near(
      x,
      y,
      Math.max(TRAIL_CLEARANCE + distance, TRAIL_SCORE_REACH),
      ({ trail, own }) =>
        (trail.detached || trail.expiresAtTick > tick) &&
        !(own && trail.createdTick > tick - SELF_TRAIL_GRACE_TICKS) &&
        hitsTrail(trail),
    )
  )
    return undefined;
  if (
    ownPath.some(
      (trail) =>
        trail.createdTick <= tick - SELF_TRAIL_GRACE_TICKS && hitsTrail(trail),
    )
  )
    return undefined;
  if (enemyPaths.some((enemy) => crossesOpponent(enemy, prediction, hitsTrail)))
    return undefined;
  return Math.sqrt(trailDistanceSquared) - RIDER_RADIUS - TRAIL_WIDTH / 2;
}

function hitsHazard(
  { game, bombs, obstacles }: Forecast,
  step: TrailSegment,
  future: number,
) {
  const { x1, y1, x2: x, y2: y, createdTick: tick } = step;
  if (
    obstacles.some((obstacle) =>
      obstacleBlocksPath(obstacle, x1, y1, x, y, TRAIL_CLEARANCE),
    )
  )
    return true;
  if (
    game.gravityFields.some(
      (field) =>
        distanceToSegmentSquared(field.x, field.y, step) <
        squared(gravityCoreRadius(field.radius) + SAFETY_MARGIN),
    )
  )
    return true;
  if (
    game.blasts.some(
      (blast) =>
        blast.expiresAtTick > tick &&
        distanceToSegmentSquared(blast.circle.x, blast.circle.y, step) <
          squared(blast.circle.radius + RIDER_RADIUS),
    )
  )
    return true;
  return bombs.some((bomb) =>
    bomb.shell
      ? segmentDistanceSquared(
          x1,
          y1,
          x,
          y,
          bomb.x + (bomb.shell.vx * (future - 1)) / TICK_HZ,
          bomb.y + (bomb.shell.vy * (future - 1)) / TICK_HZ,
          bomb.x + (bomb.shell.vx * future) / TICK_HZ,
          bomb.y + (bomb.shell.vy * future) / TICK_HZ,
        ) < squared(RIDER_RADIUS + 18)
      : bomb.explodeAtTick <= tick &&
        hypot2(x - bomb.x, y - bomb.y) < bomb.blastRange + RIDER_RADIUS,
  );
}

function planControls(plan: SteeringPlan, future: number) {
  return {
    left: plan.direction < 0 && future <= plan.turnTicks,
    right: plan.direction > 0 && future <= plan.turnTicks,
  };
}

function evaluatePlan(board: Forecast, plan: SteeringPlan, target: Target) {
  const { game, player, lookahead, near, motion, sway } = board;
  let pose: RiderPose = player,
    score = 0,
    survived = 0;
  const ownPath: TrailSegment[] = [];
  for (let future = 1; future <= lookahead; future++) {
    const tick = game.tick + future;
    const { distance, turn } = motion[future - 1]!;
    const prediction = predictStep(
      board,
      pose,
      planControls(plan, future),
      {
        distance,
        turn,
        drunkHeadingOffset: sway[future - 1]!,
      },
      tick,
    );
    const { end, trail } = prediction;
    pose = end;
    const wall = wallClearance(board, pose, future);
    if (wall < SAFETY_MARGIN) break;
    const gap = trailClearance(board, prediction, ownPath);
    if (gap === undefined || hitsHazard(board, trail, future)) break;
    const clearance = Math.min(wall, gap);
    score += Math.min(SCORE_CLEARANCE_CAP, clearance) * 0.05;
    survived++;
    ownPath.push(trail);
  }
  if (target && survived === lookahead)
    score -=
      hypot2(
        near(target.x - pose.x, game.width),
        near(target.y - pose.y, game.height),
      ) * 0.025;
  if (plan.direction === 0 && survived === lookahead) score += 1;
  return { survived, score };
}

/**
 * Replan every tick, but evaluate short turns followed by straight escape paths. `straightSafe` says whether riding
 * straight on survives as long as the chosen plan does: a held Gun sight rides straight, so it may only stay up then.
 */
export function chooseSteering(
  game: Readonly<GameState>,
  player: PlayerState,
  enemies: PlayerState[],
  {
    target,
    random,
    lookahead,
  }: { target: Target; random: number; lookahead: number },
): { direction: number; straightSafe: boolean } {
  const board = forecast(game, player, enemies, lookahead);
  let chosen = 0,
    bestSurvived = -1,
    bestScore = -Infinity,
    straightSurvived = -1;
  for (const plan of plansFor(random, lookahead)) {
    const { score, survived } = evaluatePlan(board, plan, target);
    if (plan.direction === 0) straightSurvived = survived;
    // Survival is lexicographic: a pickup or extra clearance can never buy a
    // shorter predicted life. Among equally safe paths, prefer breathing room.
    if (
      survived > bestSurvived ||
      (survived === bestSurvived && score > bestScore)
    ) {
      bestSurvived = survived;
      bestScore = score;
      chosen = plan.direction;
    }
  }
  return {
    direction: chosen,
    straightSafe: straightSurvived >= bestSurvived,
  };
}
