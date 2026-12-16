/** Recover flight, landing and jump timing from the sequence of received views. */
import type { RoundView, UnitView, ViewRules } from "../engine/view.js";
/** A landing squashes a body for this long, down to this share of its height at full falling speed. */
export const LAND_SECONDS = 0.15;
export const LAND_HEIGHT = { worker: 0.75, warrior: 0.8, queen: 0.8 } as const;
/** A Worker's jump stretches it for this long, from this shape back to its own. */
export const JUMP_SECONDS = 0.2;
export const JUMP_SHAPE = { w: 0.8, h: 1.2 } as const;
/**
 * A flap pushes up for a while rather than at once, so between two fed views it shows as a fall that gathers less
 * speed than gravity gives it. This much less, in pixels a step each step, is one flap pushing: half its thrust, so
 * the lighter gravity after a take-off does not count as one.
 */
export const flapSlowing = (rules: ViewRules): number => rules.flapThrust / 2;
/** A move of more than this many pixels a step is a respawn or a wrap, not flight. */
export const FLAP_JUMP = 8;

/** Per-slot memory of the last flap, fed once per simulation step and tolerant of a step fed again. */
export class FlapClock {
  private readonly last: number[] = [];

  note(slot: number, step: number): void {
    this.last[slot] = step;
  }

  /** Forgets flaps from the future: a rollback or a new round starts the count again. */
  rewind(step: number): void {
    for (let slot = 0; slot < this.last.length; slot += 1)
      if ((this.last[slot] ?? -Infinity) > step) this.last[slot] = -Infinity;
  }

  since(slot: number, time: number): number {
    const at = this.last[slot];
    return at === undefined ? Infinity : Math.max(0, time - at);
  }
}

/** What the renderer remembers of each slot's flight between fed views: its speed and the flaps seen pushing. */
export interface FlightTrace {
  readonly dy: readonly (number | undefined)[];
  readonly lift: readonly (number | undefined)[];
}

export const NO_FLIGHT: FlightTrace = { dy: [], lift: [] };

/** A landing, takeoff, or break in a unit's life starts a new flight trace. */
function flyingBetween(was: UnitView, unit: UnitView): boolean {
  return (
    !was.dead &&
    !unit.dead &&
    !was.grounded &&
    !unit.grounded &&
    unit.kind !== "worker"
  );
}

function unassistedFlight(unit: UnitView): boolean {
  return !unit.diving && !unit.flapped;
}

/**
 * Flaps read from movement, for a page that feeds one view per network tick: most presses fall on steps never shown.
 * Each press pushes up for FLAP_STEPS steps, so a flying unit that gathers less falling speed than gravity alone gives
 * has flaps pushing; one more of them than over the previous pair of views is a new press. `trace` is what the last
 * pair left; the result carries the new one and who flapped.
 */
export function velocityFlaps(
  before: RoundView,
  after: RoundView,
  trace: FlightTrace,
): { slots: number[]; trace: FlightTrace } {
  const steps = after.step - before.step;
  const slots: number[] = [];
  const dy: (number | undefined)[] = [];
  const lift: (number | undefined)[] = [];
  after.units.forEach((unit, slot) => {
    const was = before.units[slot];
    if (
      steps <= 0 ||
      !was ||
      !flyingBetween(was, unit) ||
      Math.abs(unit.y - was.y) > FLAP_JUMP * steps
    )
      return;
    const speed = (unit.y - was.y) / steps;
    dy[slot] = speed;
    const last = trace.dy[slot];
    if (last === undefined) return;
    const { rules } = after;
    const falling = Math.min(
      rules.flyTerminal,
      last + rules.flyGravity * steps,
    );
    const pushing = Math.max(
      0,
      Math.round((falling - speed) / steps / (flapSlowing(rules) * 2)),
    );
    lift[slot] = pushing;
    // A dive that ends slows the fall too; a flap already seen on either view explains the change.
    if (
      pushing > (trace.lift[slot] ?? 0) &&
      unassistedFlight(was) &&
      unassistedFlight(unit)
    )
      slots.push(slot);
  });
  return { slots, trace: { dy, lift } };
}

/** Slots whose dive ended between two views while still in the air: they go straight back to beating wings. */
export function diveEnds(before: RoundView, after: RoundView): number[] {
  return after.units
    .filter((unit) => {
      const was = before.units[unit.slot];
      return (
        was !== undefined &&
        was.diving &&
        !was.dead &&
        !unit.diving &&
        !unit.dead &&
        !unit.grounded
      );
    })
    .map((unit) => unit.slot);
}

/** A unit that came down onto something between two views, and how hard: 0 to 1 of the fastest fall. */
export function landings(
  before: RoundView,
  after: RoundView,
): { slot: number; strength: number }[] {
  const steps = after.step - before.step;
  if (steps <= 0) return [];
  return after.units.flatMap((unit) => {
    const was = before.units[unit.slot];
    if (!was || was.dead || unit.dead || was.grounded || !unit.grounded)
      return [];
    const fall = (unit.y - was.y) / steps;
    if (fall <= 0 || fall > FLAP_JUMP) return [];
    return [
      {
        slot: unit.slot,
        strength: Math.min(1, fall / after.rules.flyTerminal),
      },
    ];
  });
}

export interface BodyShape {
  readonly w: number;
  readonly h: number;
}

const WHOLE: BodyShape = { w: 1, h: 1 };

/**
 * How a body is stretched about its feet: squashed just after a landing (`sinceLand` seconds ago, as hard as
 * `strength`), and a Worker drawn thin and tall just after it jumps. Both ease back to the unit's own shape.
 */
export function bodyShape(
  kind: UnitView["kind"],
  sinceLand: number,
  strength: number,
  sinceJump: number,
): BodyShape {
  if (sinceLand >= 0 && sinceLand < LAND_SECONDS) {
    const left =
      (1 - sinceLand / LAND_SECONDS) * Math.max(0, Math.min(1, strength));
    const h = 1 - (1 - LAND_HEIGHT[kind]) * left;
    return { w: 1 + (1 - h) / 2, h };
  }
  if (kind === "worker" && sinceJump >= 0 && sinceJump < JUMP_SECONDS) {
    const left = 1 - sinceJump / JUMP_SECONDS;
    return {
      w: 1 - (1 - JUMP_SHAPE.w) * left,
      h: 1 + (JUMP_SHAPE.h - 1) * left,
    };
  }
  return WHOLE;
}

function freeWorker(unit: UnitView): boolean {
  return unit.kind === "worker" && !unit.dead && !unit.depositing;
}

/** Workers that left the ground upwards between two views: a jump, seen even when its own step was never shown. */
export function jumps(before: RoundView, after: RoundView): number[] {
  const steps = after.step - before.step;
  if (steps <= 0) return [];
  return after.units
    .filter((unit) => {
      const was = before.units[unit.slot];
      return (
        freeWorker(unit) &&
        was !== undefined &&
        freeWorker(was) &&
        was.grounded &&
        !unit.grounded &&
        !unit.riding &&
        !unit.eaten &&
        unit.y < was.y &&
        was.y - unit.y <= FLAP_JUMP * steps
      );
    })
    .map((unit) => unit.slot);
}
