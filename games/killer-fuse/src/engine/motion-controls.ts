import {
  PRESS_BUFFER,
  REST_SPEED,
  STUN_DRAG,
  STUN_SPEED,
  type Ratio,
} from "./tuning.js";
import type { Input, Unit } from "./types.js";

/** `value` scaled by a ratio, truncated toward zero. */
export const share = (value: number, [num, den]: Ratio): number =>
  Math.trunc((value * num) / den);

/**
 * Horizontal speed after one step of steering: `accel` toward `dir` up to `top`, and `drag` whenever the unit is not
 * pushing along its motion (coasting, turning, or faster than `top` after a bounce).
 */
export function steer(
  vx: number,
  dir: -1 | 0 | 1,
  accel: number,
  top: number,
  drag: Ratio,
): number {
  const along = dir !== 0 && vx * dir >= 0 && vx * dir <= top;
  let next = along ? vx : vx - share(vx, drag);
  if (dir === 0) return Math.abs(next) < REST_SPEED ? 0 : next;
  if (next * dir < top) next = dir * Math.min(top, next * dir + accel);
  return next;
}

/** A stunned unit's horizontal speed: capped and slowly dragged down. It cannot steer. */
export function drift(vx: number): number {
  const capped = Math.max(-STUN_SPEED, Math.min(STUN_SPEED, vx));
  return capped - share(capped, STUN_DRAG);
}

/** Ends every flap and the take-off push. */
export function fold(unit: Unit): void {
  unit.flaps.fill(0);
  unit.takeoff = 0;
}

/**
 * Whether a press takes effect this step. A press that comes while it cannot (`legal` false) is remembered for
 * PRESS_BUFFER steps and fires as soon as it can.
 */
export function buffered(unit: Unit, input: Input, legal: boolean): boolean {
  const wants = input.pressed || unit.buffer > 0;
  if (wants && legal) {
    unit.buffer = 0;
    return true;
  }
  unit.buffer = input.pressed ? PRESS_BUFFER : Math.max(0, unit.buffer - 1);
  return false;
}
