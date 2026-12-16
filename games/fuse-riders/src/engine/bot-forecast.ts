import {
  RIDER_RADIUS,
  sortedPlayers,
  sortedBombs,
  RIDER_SPEED,
  gravityBend,
  SPEED_RAMP_MAX,
  riderMotionStep,
  riderSpeedMultiplier,
  TRAIL_WIDTH,
  TICK_HZ,
  type GameState,
  type PlayerState,
} from "./game.js";
import {
  advanceRiderPose,
  type RiderPose,
  type MotionControls,
  type MotionStep,
} from "./rider-motion.js";
import { edgesOpen, obstacleDistanceSquared } from "./arena-map.js";
import { wrapCoordinate, wrapDelta, wrapImages } from "./wrap.js";
import { hasEffect, headingOffset } from "./effects.js";
import type { TrailSegment } from "./primitives.js";

export const BOT_MAX_NEARBY_TRAILS = 512;
export const squared = (x: number) => x * x;
export function distanceToSegmentSquared(
  x: number,
  y: number,
  segment: TrailSegment,
): number {
  const dx = segment.x2 - segment.x1,
    dy = segment.y2 - segment.y1,
    length = dx * dx + dy * dy;
  const fraction = length
    ? Math.max(
        0,
        Math.min(1, ((x - segment.x1) * dx + (y - segment.y1) * dy) / length),
      )
    : 0;
  return (
    squared(x - segment.x1 - fraction * dx) +
    squared(y - segment.y1 - fraction * dy)
  );
}
export const SAFETY_MARGIN = 2;
export const TRAIL_CLEARANCE = RIDER_RADIUS + TRAIL_WIDTH / 2 + SAFETY_MARGIN;
/** Clearance beyond this earns a plan nothing more. */
export const SCORE_CLEARANCE_CAP = 60;
/** How far from a predicted step a trail can still decide it: a hit needs `TRAIL_CLEARANCE` plus the step, a score this. */
export const TRAIL_SCORE_REACH =
  SCORE_CLEARANCE_CAP + RIDER_RADIUS + TRAIL_WIDTH / 2;
/** Covers rounding in the grid's bounds, so a trail is only passed over when it could not have mattered. */
const PRUNE_SLACK = 1;
/** Side of a cell of the trail grid a plan reads its nearby trails from, in world units. */
const TRAIL_CELL = 64;

interface TrailCandidate {
  trail: TrailSegment;
  own: boolean;
  distance: number;
}
/**
 * The candidate trails bucketed by the cell of their midpoint, so a predicted step reads only the cells near it instead
 * of every trail in reach. `near` visits a superset of the candidates with a point within `radius` of (x, y); cells
 * clamp to the board, which keeps that true for anything just off it.
 */
class TrailGrid {
  private readonly cells: (TrailCandidate[] | undefined)[];
  private readonly columns: number;
  private readonly rows: number;
  private halfX = 0;
  private halfY = 0;
  constructor(width: number, height: number, candidates: TrailCandidate[]) {
    this.columns = Math.max(1, Math.ceil(width / TRAIL_CELL));
    this.rows = Math.max(1, Math.ceil(height / TRAIL_CELL));
    this.cells = new Array(this.columns * this.rows);
    for (const candidate of candidates) {
      const { x1, y1, x2, y2 } = candidate.trail;
      this.halfX = Math.max(this.halfX, Math.abs(x2 - x1) / 2);
      this.halfY = Math.max(this.halfY, Math.abs(y2 - y1) / 2);
      const cell =
        this.row((y1 + y2) / 2) * this.columns + this.column((x1 + x2) / 2);
      (this.cells[cell] ??= []).push(candidate);
    }
  }
  private column(x: number): number {
    return Math.min(this.columns - 1, Math.max(0, Math.floor(x / TRAIL_CELL)));
  }
  private row(y: number): number {
    return Math.min(this.rows - 1, Math.max(0, Math.floor(y / TRAIL_CELL)));
  }
  /** Stops and answers true as soon as `visit` does. */
  near(
    x: number,
    y: number,
    radius: number,
    visit: (candidate: TrailCandidate) => boolean,
  ): boolean {
    const reachX = radius + this.halfX + PRUNE_SLACK,
      reachY = radius + this.halfY + PRUNE_SLACK;
    const lastRow = this.row(y + reachY),
      firstColumn = this.column(x - reachX),
      lastColumn = this.column(x + reachX);
    for (let row = this.row(y - reachY); row <= lastRow; row++)
      for (let column = firstColumn; column <= lastColumn; column++) {
        const cell = this.cells[row * this.columns + column];
        if (cell)
          for (const candidate of cell) if (visit(candidate)) return true;
      }
    return false;
  }
}

interface Board {
  game: Readonly<GameState>;
  open: boolean;
  lookahead: number;
}

function planningReach(
  game: Readonly<GameState>,
  riders: PlayerState[],
  lookahead: number,
) {
  // The fastest anyone here could go inside the lookahead: a Snail wearing off, or a rival's stacked Nitros, must not
  // put a trail past the horizon that is about to be reachable. The floor keeps a quarter of slack over base speed.
  let fastest = 1.25;
  for (const rider of riders)
    for (let future = 1; future <= lookahead; future++)
      fastest = Math.max(
        fastest,
        riderSpeedMultiplier(rider, game.tick + future),
      );
  return (
    (lookahead * RIDER_SPEED * fastest * SPEED_RAMP_MAX) / TICK_HZ +
    TRAIL_CLEARANCE
  );
}

function nearbyTrails(
  { game, open }: Board,
  player: PlayerState,
  reach: number,
) {
  const vantage = open
    ? wrapImages(
        game.width,
        game.height,
        player.x - reach,
        player.y - reach,
        player.x + reach,
        player.y + reach,
      )
    : [{ dx: 0, dy: 0 }];
  // Live trails within reach. Every segment on the board passes through here every tick for every bot,
  // so the loop allocates only for the candidates it keeps.
  const reachSquared = reach * reach;
  const trails: TrailCandidate[] = [];
  for (const owner of sortedPlayers(game)) {
    const own = owner.id === player.id;
    for (const trail of owner.trail) {
      if (!trail.detached && trail.expiresAtTick <= game.tick) continue;
      let distance = Infinity;
      for (const { dx, dy } of vantage)
        distance = Math.min(
          distance,
          distanceToSegmentSquared(player.x + dx, player.y + dy, trail),
        );
      if (distance < reachSquared) trails.push({ trail, own, distance });
    }
  }
  // Plans read the trails through the grid, where order never matters, so sorting only picks the nearest when there
  // are too many.
  if (trails.length > BOT_MAX_NEARBY_TRAILS) {
    trails.sort((a, b) => a.distance - b.distance);
    trails.length = BOT_MAX_NEARBY_TRAILS;
  }
  return new TrailGrid(game.width, game.height, trails);
}

function nearbyScenery(
  { game, open }: Board,
  player: PlayerState,
  reach: number,
) {
  // Scenery is lethal on contact like a trail, and unlike a trail it never expires: only the ones within reach
  // of this plan are worth testing each step. Over open edges a piece is also met where the far side puts it, so
  // each image of it that comes within reach is a piece of its own.
  return game.obstacles.flatMap((obstacle) =>
    (open
      ? wrapImages(
          game.width,
          game.height,
          obstacle.x - obstacle.halfWidth - reach,
          obstacle.y - obstacle.halfHeight - reach,
          obstacle.x + obstacle.halfWidth + reach,
          obstacle.y + obstacle.halfHeight + reach,
        )
      : [{ dx: 0, dy: 0 }]
    )
      .map(({ dx, dy }) =>
        dx === 0 && dy === 0
          ? obstacle
          : { ...obstacle, x: obstacle.x + dx, y: obstacle.y + dy },
      )
      .filter(
        (piece) =>
          obstacleDistanceSquared(piece, player.x, player.y) < reach * reach,
      ),
  );
}

/** Wrap both ends by the same amount to preserve an unbroken segment at a seam. */
export function predictStep(
  { game, open, lookahead }: Board,
  pose: RiderPose,
  controls: MotionControls,
  motion: MotionStep,
  tick: number,
) {
  const next = advanceRiderPose(
    {
      x: pose.x,
      y: pose.y,
      drunkHeadingOffset: pose.drunkHeadingOffset,
      angle: pose.angle + gravityBend(game.gravityFields, pose, motion.turn),
    },
    controls,
    motion,
  );
  const shiftX = open ? wrapCoordinate(next.x, game.width) - next.x : 0,
    shiftY = open ? wrapCoordinate(next.y, game.height) - next.y : 0;
  const end = { ...next, x: next.x + shiftX, y: next.y + shiftY };
  const trail: TrailSegment = {
    x1: pose.x + shiftX,
    y1: pose.y + shiftY,
    x2: end.x,
    y2: end.y,
    createdTick: tick,
    expiresAtTick: tick + lookahead,
  };
  return { end, trail, distance: motion.distance, future: tick - game.tick };
}

// Assume visible opponents continue straight; never inspect their queued inputs.
// Their predicted trail remains dangerous after their head has passed a crossing.
// Holes that close inside the lookahead are planned as if they stayed: a bot expects the curve a moment too long, never too short.
function predictOpponent(board: Board, enemy: PlayerState) {
  const { game, lookahead } = board;
  let pose: RiderPose = enemy;
  const path = Array.from({ length: lookahead }, (_, index) => {
    const tick = game.tick + index + 1;
    const step = predictStep(
      board,
      pose,
      { left: false, right: false },
      {
        ...riderMotionStep(enemy, tick, game.roundStartedTick),
        drunkHeadingOffset: headingOffset(game.seed, enemy, tick),
      },
      tick,
    );
    pose = step.end;
    return step.trail;
  });
  // A black hole curves a coasting rider too, so its path is only one straight trail on a field without any.
  return {
    path,
    straight:
      !hasEffect(enemy, "drunk", game.tick) &&
      enemy.drunkHeadingOffset === 0 &&
      game.gravityFields.length === 0,
  };
}

/** All steering plans use the same observations and time-dependent effects. */
export function forecast(
  game: Readonly<GameState>,
  player: PlayerState,
  enemies: PlayerState[],
  lookahead: number,
) {
  const reach = planningReach(game, [player, ...enemies], lookahead);
  // Over open edges the board is a torus: a trail just past an edge is as near as one just short of it, a plan that
  // rides off one side carries on from the other, and the walls are not there to be afraid of.
  const open = edgesOpen(game);
  const near = (delta: number, size: number) =>
    open ? wrapDelta(delta, size) : delta;
  const board = { game, open, lookahead };
  const grid = nearbyTrails(board, player, reach);
  const enemyPaths = enemies
    .filter(
      (enemy) =>
        squared(near(enemy.x - player.x, game.width)) +
          squared(near(enemy.y - player.y, game.height)) <
        squared(reach * 2),
    )
    .map((enemy) => predictOpponent(board, enemy));
  const bombs = sortedBombs(game);
  const obstacles = nearbyScenery(board, player, reach);
  // The sway ahead is the same whichever way the bot steers, so every plan reads one forecast of it.
  const sway = Array.from({ length: lookahead }, (_, future) =>
    headingOffset(game.seed, player, game.tick + future + 1),
  );
  // So is the rider's own motion: speed and turn rate depend on the tick, never on the plan.
  const motion = Array.from({ length: lookahead }, (_, future) =>
    riderMotionStep(player, game.tick + future + 1, game.roundStartedTick),
  );
  return {
    ...board,
    player,
    near,
    grid,
    enemyPaths,
    bombs,
    obstacles,
    sway,
    motion,
  };
}
export type Forecast = ReturnType<typeof forecast>;
