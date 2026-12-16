import {
  DIVE_SPEED,
  speedy,
  DIVE_ACCEL_X,
  WING_WALK_SPEED,
  WING_WALK_ACCEL,
  WING_WALK_DRAG,
  FLY_SPEED,
  FLY_DRAG,
  FLY_ACCEL,
  FLAP_STEPS,
  FLAP_THRUST,
  FLY_GRAVITY,
  FLY_GRAVITY_LIGHT,
  FLY_MAX_RISE,
  FLY_TERMINAL,
  SPEED_RISE,
  TAKEOFF_STEPS,
  TAKEOFF_THRUST,
} from "./tuning.js";
import type { Input, Unit } from "./types.js";
import { buffered, steer, share, fold } from "./motion-controls.js";

function updateDive(unit: Unit, input: Input, grounded: boolean) {
  const mayDive =
    unit.kind === "queen" &&
    !grounded &&
    input.down &&
    !unit.dashing &&
    !(unit.stun > 0 && unit.regular);
  if (mayDive) {
    if (!unit.diving && !unit.downHeld) {
      fold(unit);
      unit.diving = true;
    }
  } else unit.diving = false;
}
function applyThrust(unit: Unit) {
  let thrust = 0;
  if (unit.takeoff > 0) {
    thrust += TAKEOFF_THRUST;
    unit.takeoff -= 1;
  }
  for (let i = 0; i < unit.flaps.length; i += 1)
    if (unit.flaps[i]! > 0) {
      thrust += FLAP_THRUST;
      unit.flaps[i] = unit.flaps[i]! - 1;
    }
  const rise =
    unit.speed && unit.kind === "warrior"
      ? share(FLY_MAX_RISE, SPEED_RISE)
      : FLY_MAX_RISE;
  const gravity = unit.light ? FLY_GRAVITY_LIGHT : FLY_GRAVITY;
  unit.vy = Math.max(-rise, Math.min(FLY_TERMINAL, unit.vy + gravity - thrust));
}

/** A Warrior's or Queen's vertical controls for one step: take-off, flaps, dive and gravity. */
export function fly(unit: Unit, input: Input, grounded: boolean): void {
  updateDive(unit, input, grounded);
  const press = buffered(unit, input, unit.stun === 0 && !unit.diving);
  if (unit.diving) {
    // No onset: she falls at the dive speed from its first step.
    unit.vy = DIVE_SPEED;
    return;
  }
  if (press && grounded) {
    // A take-off is not a flap, and it ends any that were running.
    fold(unit);
    unit.takeoff = TAKEOFF_STEPS;
    unit.light = true;
    unit.flapped = true;
  } else if (press) {
    const free = unit.flaps.indexOf(0);
    if (free >= 0) {
      unit.flaps[free] = FLAP_STEPS;
      unit.flapped = true;
    }
  }

  applyThrust(unit);
}

export function steerWings(unit: Unit, dir: -1 | 0 | 1, grounded: boolean) {
  unit.vx = steer(
    unit.vx,
    dir,
    unit.diving ? DIVE_ACCEL_X : grounded ? WING_WALK_ACCEL : FLY_ACCEL,
    speedy(grounded ? WING_WALK_SPEED : FLY_SPEED, unit.speed),
    grounded ? WING_WALK_DRAG : FLY_DRAG,
  );
}
