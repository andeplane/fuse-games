import { wrapDelta } from "./maps.js";
import { UNREACHABLE } from "./nav.js";
import { S } from "./tuning.js";
import type { Input, Round, Unit } from "./types.js";
import { centreY, held } from "./units.js";

export const sign = (value: number): -1 | 0 | 1 =>
  value > 0 ? 1 : value < 0 ? -1 : 0;
export const go = (dir: number, pressed = false, held = pressed): Input => ({
  left: dir < 0,
  right: dir > 0,
  down: false,
  held,
  pressed,
  attack: false,
});

/** Straight-line distance stand-in that needs no square root: the longer side plus half the shorter. */
export function reach(dx: number, dy: number): number {
  const ax = Math.abs(dx),
    ay = Math.abs(dy);
  return ax > ay ? ax + Math.trunc(ay / 2) : ay + Math.trunc(ax / 2);
}
export const distance = (a: Unit, b: Unit): number =>
  reach(wrapDelta(b.x, a.x), centreY(b) - centreY(a));

/** The enemies that are in play: alive, not in the snail's mouth, a gate or a hive hole. */
export const enemiesOf = (state: Round, unit: Unit): Unit[] =>
  state.units.filter(
    (other) =>
      !other.dead && !other.eaten && !held(other) && other.team !== unit.team,
  );

export function nearest(
  from: Unit,
  units: readonly Unit[],
  cost: (unit: Unit) => number = () => 0,
): Unit | undefined {
  let best: Unit | undefined,
    bestCost = UNREACHABLE * S;
  for (const unit of units) {
    const total = distance(from, unit) + cost(unit);
    if (total < bestCost) {
      best = unit;
      bestCost = total;
    }
  }
  return best;
}
