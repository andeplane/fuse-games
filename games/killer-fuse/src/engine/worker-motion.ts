import {
  JUMP_CUT_FORCE,
  JUMP_CUT_STEPS,
  JUMP_EASE,
  JUMP_HOLD_FORCE,
  JUMP_HOLD_STEPS,
  JUMP_RELIEF,
  JUMP_SPEED,
  RUN_SPEED,
  WORKER_ACCEL,
  WORKER_AIR_DRAG,
  WORKER_GRAVITY,
  WORKER_GRAVITY_LEDGE,
  WORKER_GROUND_DRAG,
  WORKER_TERMINAL,
  speedy,
} from "./tuning.js";
import type { Input, Unit } from "./types.js";
import { buffered, steer, drift } from "./motion-controls.js";

/** A Worker's jump for one step: the launch, the push while the button stays held, and gravity. */
function jump(unit: Unit, input: Input, grounded: boolean): void {
  if (buffered(unit, input, unit.stun === 0 && (grounded || unit.coyote > 0))) {
    unit.vy = -JUMP_SPEED;
    unit.jumping = true;
    unit.jumpStep = 1;
    unit.light = false;
    unit.flapped = true;
    unit.coyote = 0;
  }
  if (unit.coyote > 0) unit.coyote -= 1;
  let force = 0;
  if (unit.jumping) {
    const k = unit.jumpStep - 1;
    if (input.held || k === 0) {
      force =
        k < JUMP_HOLD_STEPS
          ? JUMP_HOLD_FORCE
          : (JUMP_RELIEF[k - JUMP_HOLD_STEPS] ?? 0);
      unit.jumpStep += 1;
    } else {
      // Let go: a short hop early on, a quick fade later in the hold, nothing once the push was easing anyway.
      unit.jumping = false;
      unit.jumpStep = 0;
      if (k <= JUMP_CUT_STEPS) force = -JUMP_CUT_FORCE;
      else if (k < JUMP_HOLD_STEPS) {
        force = JUMP_EASE[0];
        unit.jumpStep = -1;
      }
    }
  } else if (unit.jumpStep < 0) {
    force = JUMP_EASE[1];
    unit.jumpStep = 0;
  }
  const gravity = unit.light ? WORKER_GRAVITY_LEDGE : WORKER_GRAVITY;
  unit.vy = Math.max(
    -JUMP_SPEED,
    Math.min(WORKER_TERMINAL, unit.vy + gravity - force),
  );
}

export function moveWorker(
  unit: Unit,
  input: Input,
  {
    dir,
    grounded,
    stunned,
  }: { dir: -1 | 0 | 1; grounded: boolean; stunned: boolean },
) {
  unit.diving = false;
  unit.vx = stunned
    ? drift(unit.vx)
    : steer(
        unit.vx,
        dir,
        WORKER_ACCEL,
        speedy(RUN_SPEED, unit.speed),
        grounded ? WORKER_GROUND_DRAG : WORKER_AIR_DRAG,
      );
  jump(unit, input, grounded);
}
