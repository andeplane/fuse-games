import {
  OGRE,
  OGRE_RECOVER,
  QUAKE_SPEED,
  QUAKE_STEPS,
  SLAM_REACH,
  SLAM_STEPS,
  STAGGER_STEPS,
  SWEEP_STEPS,
  SWEEP_WINDUP,
} from "./tuning.js";
import { SUB } from "./coordinates.js";

/**
 * An ogre's timing in steps, to time its frames: the slam's wind-up calm and enraged (the hammer lands on the step
 * after the last), the slam's follow-through, the sweep's wind-up (it lands on that `animStep`) and length, the
 * recovery and the stagger.
 */
export const OGRE_STEPS = {
  windup: OGRE.calm.windup,
  rageWindup: OGRE.rage.windup,
  slam: SLAM_STEPS,
  sweepWindup: SWEEP_WINDUP,
  sweep: SWEEP_STEPS,
  recover: OGRE_RECOVER,
  stagger: STAGGER_STEPS,
} as const;
/**
 * The slam's shockwave in pixels: its front runs `QUAKE_SPEED` a step on from `SLAM_REACH` in front of the ogre, `n`
 * steps into the slam, for `1 ≤ n ≤ QUAKE_STEPS`.
 */
export const QUAKE = {
  reach: SLAM_REACH / SUB,
  speed: QUAKE_SPEED / SUB,
  steps: QUAKE_STEPS,
} as const;
