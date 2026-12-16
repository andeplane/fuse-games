import { BLAST_VISIBLE_TICKS, TICK_HZ, TRAIL_WIDTH } from "./tuning.js";
import { GUN_HEADSHOT_RADIUS, GUN_HOLE_RADIUS, GUN_RADIUS } from "./gun.js";
import {
  PORTAL_WALL_HALF_WIDTH,
  PORTAL_LIFETIME_TICKS,
  PORTAL_WARMUP_TICKS,
} from "./portal.js";
import { TRAIL_DECAY_PAUSE_TICKS } from "./trail-lifecycle.js";

/**
 * Rule values a screen needs, as data. A renderer never imports a balance constant: what it must know about the
 * rules is either here, or already worked out per rider, bomb or field below.
 */
export interface ViewRules {
  /** Simulation ticks per second. */
  tickHz: number;
  /** How long a blast stays in `blasts`: with `expiresAtTick` it gives a blast's age. */
  blastVisibleTicks: number;
  /** The width a trail collides at, which is the width it is drawn and burnt at. */
  trailWidth: number;
  /** How long a detached or dead trail holds still before it starts to shrink from `detached.decayStartTick`. */
  trailDecayPauseTicks: number;
  /** A gun ray's radius: where it stops against a wall or a piece of scenery. */
  gunRadius: number;
  /** The hole a gun ray cuts in a trail: the new ends of the cut lie this far from where it stopped. */
  gunHoleRadius: number;
  /** How close a gun ray passes to a rider's centre and kills it. */
  gunHeadshotRadius: number;
  /** Half the thickness of a portal gate: a ray stops this far plus its own radius from the gate's line. */
  portalWallHalfWidth: number;
  portalLifetimeTicks: number;
  portalWarmupTicks: number;
}

export const RULES_VIEW: ViewRules = Object.freeze({
  tickHz: TICK_HZ,
  blastVisibleTicks: BLAST_VISIBLE_TICKS,
  trailWidth: TRAIL_WIDTH,
  trailDecayPauseTicks: TRAIL_DECAY_PAUSE_TICKS,
  gunRadius: GUN_RADIUS,
  gunHoleRadius: GUN_HOLE_RADIUS,
  gunHeadshotRadius: GUN_HEADSHOT_RADIUS,
  portalWallHalfWidth: PORTAL_WALL_HALF_WIDTH,
  portalLifetimeTicks: PORTAL_LIFETIME_TICKS,
  portalWarmupTicks: PORTAL_WARMUP_TICKS,
});
