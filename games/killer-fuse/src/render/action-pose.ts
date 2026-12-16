import type { UnitView, ViewRules } from "../engine/view.js";
/**
 * How many pixels a dashing unit's sprite is raised over its feet. The engine lifts a dashing unit's movement box
 * (a Warrior tucks its legs, a Queen lies flat at chest height), so on the ground its feet read that far under the
 * floor. The sprite is raised until the lowest painted row of its pose, `gap` pixels over the anchor, sits on the
 * bottom of that box: it then skims the floor in a ground dash and its blade is level with the engine's in the air.
 */
export function dashLift(
  unit: UnitView,
  gap: number,
  rules: ViewRules,
): number {
  if (!unit.dashing || unit.kind === "worker") return 0;
  return Math.max(0, rules.dashLift[unit.kind] - gap);
}

/**
 * How far a diving Queen's blade must be drawn on below the painted one, whose tip is `painted` pixels under her
 * feet, to end where the engine's does (`rules.diveTip`). Nothing when the art is within a pixel of it.
 */
export function diveReach(painted: number, rules: ViewRules): number {
  const missing = Math.round(rules.diveTip - painted);
  return missing > 1 ? missing : 0;
}

export type Sword = "none" | "ready" | "lethal" | "cooling";

/** What a fighter's sword is doing: it kills while lethal, and cannot be swung again until the cooldown is over. */
export function swordOf(unit: UnitView): Sword {
  if (unit.kind === "worker" || unit.dead) return "none";
  if (unit.attacking) return "lethal";
  return unit.attackStep > 0 ? "cooling" : "ready";
}

/** One line of the streak behind a dashing unit: `back` pixels behind its middle, `up` over its feet, `length` long. */
export interface StreakLine {
  readonly back: number;
  readonly up: number;
  readonly length: number;
}

/** The longest line of a dash's streak, in pixels. */
export const STREAK_LENGTH = 12;

/**
 * The speed lines behind a dashing unit whose painted body spans `low` to `high` pixels over its feet and reaches
 * `behind` pixels back from its middle: three of them over the body, long as the dash starts and short as it ends.
 * `lethal` is how many steps the dash lasts.
 */
export function dashStreak(
  attackStep: number,
  lethal: number,
  low: number,
  high: number,
  behind: number,
): StreakLine[] {
  if (attackStep < 1 || attackStep > lethal) return [];
  const left = 1 - (attackStep - 1) / lethal;
  // The middle line is the longest and the outer two start a little further back.
  return [0, 0.5, 1].map((share, index) => ({
    back: behind + (index === 1 ? 0 : 2),
    up: Math.round(low + (high - low) * share),
    length: Math.max(
      2,
      Math.round(STREAK_LENGTH * left * (index === 1 ? 1 : 0.6)),
    ),
  }));
}
