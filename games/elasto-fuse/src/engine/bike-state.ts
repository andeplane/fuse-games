import { WORLD_LIMIT, type Compiled } from "./level.js";

/**
 * The bike: a frame, two wheels on springs and the rider's sprung body point, stepped with a fixed time step. The
 * model and every constant follow `docs/design/elasto-fuse-mechanics.md`. Time is in the model's own unit (`DT` a
 * step); lengths are world units, angles radians counter-clockwise, y up.
 *
 * The state is numbers only (flags are 0 or 1), so a checkpoint is the list of them in `BIKE_KEYS` order.
 */
export const BIKE_KEYS = [
  "fx",
  "fy",
  "fvx",
  "fvy",
  "frot",
  "fspin",
  "lx",
  "ly",
  "lvx",
  "lvy",
  "lrot",
  "lspin",
  "rx",
  "ry",
  "rvx",
  "rvy",
  "rrot",
  "rspin",
  "bx",
  "by",
  "bvx",
  "bvy",
  "hx",
  "hy",
  "flipped",
  "gravity",
  "braking",
  "relL",
  "relR",
  "voltR",
  "voltL",
  "voltRAt",
  "voltLAt",
  "savedR",
  "savedL",
  "lastVolt",
  "clock",
] as const;
export type BikeKey = (typeof BIKE_KEYS)[number];
/**
 * `f*` the frame, `l*`/`r*` the left and right wheel (position, velocity, rotation, spin), `b*` the rider's body
 * point, `h*` the head's centre. `relL`/`relR` are the wheels' angles to the frame as the brake caught them.
 * `flipped` is 1 when the bike faces right (the original's bike starts facing left, unflipped).
 * `voltR`/`voltL` say a volt's kick is still to be taken back, `volt*At` and `lastVolt` are steps of `clock`, the
 * steps this bike has been ridden.
 */
export type Bike = Record<BikeKey, number>;

/** The model's time per step: a 50 ms log tick is four steps, just under the original's cap of 0.0055 a step. */
export const DT = (0.05 * 0.4368) / 4;

export const WHEEL_RADIUS = 0.4,
  HEAD_RADIUS = 0.238,
  OBJECT_RADIUS = 0.4;
/** The wheels' rest places in the frame, and the rider's body point above its centre. */
export const WHEEL_DX = 0.85,
  WHEEL_DY = -0.6,
  BODY_UP = 0.44;
/** The head's centre from the body point: towards the way the bike faces, and up. */
export const HEAD_AHEAD = 0.09,
  HEAD_UP = 0.63;
/** A volt's kick is taken back after this long, and the next volt waits this long, in steps. */
export const VOLT_LENGTH = 0.1 / DT,
  VOLT_GAP = 0.4 / DT;

export const GRAVITY_DOWN = 1;

/** The bike at rest on the level's start: its left wheel on it, facing right unless the level says left. */
export function resetBike(level: Compiled): Bike {
  const lx = level.level.start.x,
    ly = level.level.start.y;
  const fx = lx + WHEEL_DX,
    fy = ly - WHEEL_DY;
  const flipped = level.level.faceLeft ? 0 : 1;
  return {
    fx,
    fy,
    fvx: 0,
    fvy: 0,
    frot: 0,
    fspin: 0,
    lx,
    ly,
    lvx: 0,
    lvy: 0,
    lrot: 0,
    lspin: 0,
    rx: fx + WHEEL_DX,
    ry: ly,
    rvx: 0,
    rvy: 0,
    rrot: 0,
    rspin: 0,
    bx: fx,
    by: fy + BODY_UP,
    bvx: 0,
    bvy: 0,
    hx: fx + (flipped ? HEAD_AHEAD : -HEAD_AHEAD),
    hy: fy + BODY_UP + HEAD_UP,
    flipped,
    gravity: GRAVITY_DOWN,
    braking: 0,
    relL: 0,
    relR: 0,
    voltR: 0,
    voltL: 0,
    voltRAt: 0,
    voltLAt: 0,
    savedR: 0,
    savedL: 0,
    lastVolt: -VOLT_GAP - 1,
    clock: 0,
  };
}

const flag = (value: number): boolean => value === 0 || value === 1;
const BOUND = WORLD_LIMIT * 4,
  SPEED_BOUND = 1e5;
/** Whether `bike` is a state the step can have left: flags are flags and nothing has run away. */
export function validBike(bike: Bike): boolean {
  return (
    flag(bike.flipped) &&
    flag(bike.braking) &&
    flag(bike.voltR) &&
    flag(bike.voltL) &&
    Number.isInteger(bike.gravity) &&
    bike.gravity >= 0 &&
    bike.gravity <= 3 &&
    Number.isInteger(bike.clock) &&
    bike.clock >= 0 &&
    !runaway(bike)
  );
}
export function runaway(bike: Bike): boolean {
  for (const key of BIKE_KEYS) {
    const value = bike[key];
    // NaN fails every comparison, so it is caught here too.
    if (!(Math.abs(value) <= SPEED_BOUND)) return true;
  }
  return !(
    Math.abs(bike.fx) <= BOUND &&
    Math.abs(bike.fy) <= BOUND &&
    Math.abs(bike.lx) <= BOUND &&
    Math.abs(bike.ly) <= BOUND &&
    Math.abs(bike.rx) <= BOUND &&
    Math.abs(bike.ry) <= BOUND
  );
}
