import {
  BEAST_HALF_W,
  DRAKE_INHALE,
  FLAME_LANE,
  FLAME_LENGTH,
  FLAME_STEPS,
  LANCE_STEPS,
  LANCE_WINDUP,
  flameAt,
  PANIC_STEPS,
  SADDLE,
  TAIL_REACH,
  TAIL_STEPS,
  TAIL_WINDUP,
  WANDER_TURN,
} from "./tuning.js";
import { SUB } from "./coordinates.js";
import { JUMP_RISE_STEPS } from "./hero-timing.js";

/**
 * A clawbeak's timing in steps, to time its frames (`MountAnim`): the tail sweep's wind-up (it lands on that
 * `animStep`) and length, the panic after losing a rider, the steps a wanderer walks before turning, and a hero's hop's
 * rise (it climbs on every `animStep` below `hopRise`, as a hero's jump).
 */
export const CLAWBEAK_STEPS = {
  windup: TAIL_WINDUP,
  sweep: TAIL_STEPS,
  panic: PANIC_STEPS,
  turn: WANDER_TURN,
  hopRise: JUMP_RISE_STEPS,
} as const;
/** In pixels: the saddle's height over the beast's feet, the tail's reach either side, and half the beast's width. */
export const CLAWBEAK = {
  saddle: SADDLE / SUB,
  reach: TAIL_REACH / SUB,
  half: BEAST_HALF_W / SUB,
} as const;

/**
 * An ember drake's timing in steps, to time its frames (`MountAnim`): the breath's inhale (the flame is out from that
 * `animStep`) and its whole length, the captain's saddle thrust's wind-up (it lands on that `animStep`) and length, and
 * as a clawbeak's, the panic, the wanderer's turn and a hop's rise.
 */
export const DRAKE_STEPS = {
  inhale: DRAKE_INHALE,
  breathe: DRAKE_INHALE + FLAME_STEPS,
  lanceWindup: LANCE_WINDUP,
  lance: LANCE_STEPS,
  panic: PANIC_STEPS,
  turn: WANDER_TURN,
  hopRise: JUMP_RISE_STEPS,
} as const;
/** In pixels: the flame's mouth in front of the drake's centre, its longest run from there, and its lane either side. */
export const FLAME = {
  mouth: BEAST_HALF_W / SUB,
  length: FLAME_LENGTH / SUB,
  lane: FLAME_LANE / SUB,
} as const;
/**
 * How far in front of a breathing drake's centre its flame's front is, in pixels, `animStep` steps into `breathe`: 0
 * while it inhales and once it is over; it runs out from the mouth, holds at its length and draws back. Never throws:
 * an odd step is rounded down to a whole one, and one that is not a number has no flame.
 */
export const flamePx = (animStep: number): number =>
  Number.isFinite(animStep) ? flameAt(Math.floor(animStep)) / SUB : 0;
