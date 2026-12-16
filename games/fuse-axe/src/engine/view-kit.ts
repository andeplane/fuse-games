import { ENEMY_BODY, type EnemyKind } from "./tuning.js";
import {
  CAMERA_END,
  FLOOR_BOTTOM,
  FLOOR_TOP,
  STAGE_LENGTH,
  SUB,
} from "./coordinates.js";
import { STAGES } from "./stages.js";

/** The engine constants the renderer may read, in whole pixels where they are distances. */
export {
  VIEW_W,
  VIEW_H,
  STEPS_PER_SECOND,
  STEPS_PER_TICK,
  CAPACITY,
  HERO_KINDS,
  ENEMY_KINDS,
  ENEMY_HP,
  TIERS,
  LAND_STEPS,
  HURT_STEPS,
  DOWN_STEPS,
  GETUP_STEPS,
  DEAD_STEPS,
  FX_LIFE,
  HERO_HP,
  LIVES,
  HERO_HURT_STEPS,
  HERO_DOWN_STEPS,
  GETUP_GRACE,
  RESPAWN_DELAY,
  ATTACK_STEPS,
  RECOVER_STEPS,
  GRAB_STEPS,
  THROW_STEPS,
  MAGIC_TAP,
  CHARGE_STEPS,
  SPELL_KINDS,
  MOUNT_KINDS,
} from "./tuning.js";
export {
  BONE_ONLY,
  BONEWALKER_STATES,
  DRAKE_ONLY,
  ENEMY_STATES,
  FX_KINDS,
  HERO_STATES,
  IMP_ONLY,
  LANCER_ONLY,
  MOUNT_STATES,
  OGRE_ONLY,
  VORHAL_ONLY,
  VORHAL_STATES,
} from "./world.js";

/** The floor band's top and bottom screen rows. */
export const FLOOR_TOP_PX = FLOOR_TOP / SUB;
export const FLOOR_BOTTOM_PX = FLOOR_BOTTOM / SUB;
/** Stage 1's length and the furthest the camera's left edge goes. */
export const STAGE_LENGTH_PX = STAGE_LENGTH / SUB;
export const CAMERA_END_PX = CAMERA_END / SUB;
/** How many stages the run has: `WorldView.stage` runs from 1 to this. */
export const STAGE_COUNT = STAGES.length;
/** A stage's plan, by number; a stage this build lacks (a newer one) has Stage 1's road. */
const roadOf = (stage: number) =>
  (Number.isInteger(stage) && STAGES[stage - 1]) || STAGES[0]!;
/** A stage's length and the furthest the camera's left edge goes on it, in pixels. */
export const stageLengthPx = (stage: number): number =>
  roadOf(stage).length / SUB;
export const cameraEndPx = (stage: number): number =>
  roadOf(stage).cameraEnd / SUB;
/**
 * Half an enemy's width, by kind (an ogre's body is bigger): a spell's blow lands only on those at least this far
 * inside either edge of the screen. A kind this build lacks (a newer one) has the ravager's.
 */
export const enemyHalfWPx = (kind: EnemyKind): number =>
  (Object.hasOwn(ENEMY_BODY, kind) ? ENEMY_BODY[kind] : ENEMY_BODY.ravager)
    .half / SUB;

/** A stage's open graves the bonewalkers rise from, as [x along the road, the depth they lie at] in pixels. */
export const gravesPx = (
  stage: number,
): readonly (readonly [number, number])[] =>
  (roadOf(stage).graves ?? []).map(({ x, y }) => [x / SUB, y / SUB] as const);

export {
  type SwingSteps,
  type Swings,
  SWING_STEPS,
  BACK_STEPS,
  type DashSteps,
  DASH_STEPS,
  STAB_STEPS,
  JUMP_RISE_STEPS,
  type SpellSteps,
  SPELL_STEPS,
} from "./hero-timing.js";
export {
  WINDUP_STEPS,
  LANCER_STEPS,
  BONEWALKER_STEPS,
  BONE_SWORD,
  SPEAR,
} from "./enemy-timing.js";
export { OGRE_STEPS, QUAKE } from "./ogre-timing.js";
export { VORHAL_STEPS, CUT, SIGIL } from "./vorhal-timing.js";
export {
  CLAWBEAK_STEPS,
  CLAWBEAK,
  DRAKE_STEPS,
  FLAME,
  flamePx,
} from "./mount-timing.js";
