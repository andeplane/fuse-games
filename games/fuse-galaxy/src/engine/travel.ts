import { PERCENT, ceilDiv, isqrt, max, min, percentOf } from "./math.js";
import type { Rules } from "./rules.js";
import { SHIP_CLASSES, type ShipCounts, type Mission } from "./world.js";

export const shipTotal = (ships: Readonly<Partial<ShipCounts>>): number =>
  SHIP_CLASSES.reduce((sum, shipClass) => sum + (ships[shipClass] ?? 0), 0);

/** The straight-line distance between two map positions, rounded down. */
export function distance(
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number },
): number {
  const dx = a.x - b.x,
    dy = a.y - b.y;
  return isqrt(dx * dx + dy * dy);
}

/**
 * How long a fleet of these ships takes to reach a planet: it flies at its slowest ship's speed, faster with travel
 * research. An attack musters longer and flies slower than any other mission, so the planet it is aimed at can be
 * reinforced before it lands.
 */
export function travelTicks(
  origin: { readonly x: number; readonly y: number },
  target: { readonly x: number; readonly y: number },
  ships: Readonly<Partial<ShipCounts>>,
  travelLevel: number,
  rules: Rules,
  mission: Mission = "defend",
): number {
  let speed = 0;
  for (const shipClass of SHIP_CLASSES)
    if ((ships[shipClass] ?? 0) > 0)
      speed =
        speed === 0
          ? rules.ships[shipClass].speed
          : min(speed, rules.ships[shipClass].speed);
  const flight = ceilDiv(
    distance(origin, target) * PERCENT,
    max(1, speed) * (PERCENT + travelLevel * rules.fleet.travelPercentPerLevel),
  );
  return mission === "attack"
    ? rules.fleet.attackLaunchTicks +
        percentOf(flight, rules.fleet.attackTravelPercent)
    : rules.fleet.launchTicks + flight;
}
