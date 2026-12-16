import {
  ATTACK_STEPS,
  BONE_REACH,
  BONEWALKER,
  PILE_STEPS,
  REASSEMBLE_STEPS,
  RECOVER_STEPS,
  RISE_STEPS,
  LANCE_RECOVER,
  LANCER,
  LEAP_STEPS,
  PLUNGE_REACH,
  PLUNGE_STEPS,
  SPEAR_REACH,
  THRUST_STEPS,
  RAVAGER,
  type Tier,
} from "./tuning.js";
import { GRAVITY, JUMP_VZ, SUB } from "./coordinates.js";

/** Each tier's wind-up in steps (ash, rust, violet): the mace lands on the step after the last. */
export const WINDUP_STEPS: Readonly<Record<Tier, number>> = {
  0: RAVAGER[0].windup,
  1: RAVAGER[1].windup,
  2: RAVAGER[2].windup,
};

/**
 * A lancer's timing in steps, to time its frames: the thrust's wind-up per tier (the spear lands on the step after the
 * last), the steps the spear stays out (`thrust`) and the lancer stands open after it (`recover`), the leap's steps
 * (`animStep` 0 takes off from the floor, it climbs on every step up to `leapApex` and falls after, landing on the step
 * that would be `leap`) and the steps it stands over the spear it drove down landing (`plunge`).
 */
export const LANCER_STEPS = {
  windup: {
    0: LANCER[0].windup,
    1: LANCER[1].windup,
    2: LANCER[2].windup,
  } satisfies Readonly<Record<Tier, number>>,
  thrust: THRUST_STEPS,
  recover: LANCE_RECOVER,
  leap: LEAP_STEPS,
  // Step `n` of the leap moves it by the launch speed less `n − 1` pulls of gravity.
  leapApex: 1 + Math.floor((JUMP_VZ - 1) / GRAVITY),
  plunge: PLUNGE_STEPS,
} as const;
/**
 * A bonewalker's timing in steps, to time its frames: the rise out of its grave (it stands clear of it on `animStep`
 * `rise`), the sword's wind-up per tier (it lands on the step after the last), the swing (`attack`) and `recover` as a
 * ravager's, the bone pile's lie before it pulls itself together (`pile`) and the reassembly (`reassemble`).
 */
export const BONEWALKER_STEPS = {
  rise: RISE_STEPS,
  windup: {
    0: BONEWALKER[0].windup,
    1: BONEWALKER[1].windup,
    2: BONEWALKER[2].windup,
  } satisfies Readonly<Record<Tier, number>>,
  attack: ATTACK_STEPS,
  recover: RECOVER_STEPS,
  pile: PILE_STEPS,
  reassemble: REASSEMBLE_STEPS,
} as const;
/** In pixels: how far a bonewalker's sword reaches in front of its centre, by tier (the violet knight's furthest). */
export const BONE_SWORD: Readonly<Record<Tier, number>> = {
  0: BONE_REACH[0] / SUB,
  1: BONE_REACH[1] / SUB,
  2: BONE_REACH[2] / SUB,
};
/** In pixels: how far the thrust's spear reaches in front of the lancer's centre, and the landing strike's. */
export const SPEAR = {
  reach: SPEAR_REACH / SUB,
  plunge: PLUNGE_REACH / SUB,
} as const;
