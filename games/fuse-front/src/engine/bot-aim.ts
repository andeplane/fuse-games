import { levelOf } from "./hero.js";
import { div, isqrt } from "./math.js";
import { tileOf } from "./move.js";
import { kitOf, type Chosen } from "./spells.js";
import type { Command } from "./step.js";
import { TILE, UNITS, teamOf } from "./tuning.js";
import { NEUTRAL, unitCap, type Hero, type World } from "./world.js";
import type { Profile } from "./bot.js";

/** Targeting and spell readiness shared by the lane and factory bots. */
export const NEAR = 8 * TILE;

export type Spot = { x: number; y: number };
export const d2 = (ax: number, ay: number, bx: number, by: number): number =>
  (ax - bx) * (ax - bx) + (ay - by) * (ay - by);
export const near = (a: Spot, b: Spot, r: number) =>
  d2(a.x, a.y, b.x, b.y) <= r * r;
export const tileOfSpot = (a: Spot): [number, number] => [
  tileOf(a.x),
  tileOf(a.y),
];
export const lowest = (heroes: Hero[]) =>
  heroes.reduce<Hero | undefined>(
    (a, b) => (a && a.hp <= b.hp ? a : b),
    undefined,
  );

/** The tile DASH's reach toward `at`, or `at`'s when nearer. */
export function dashToward(hero: Hero, at: Spot): [number, number] {
  const [dx, dy] = [at.x - hero.x, at.y - hero.y];
  const [length, reach] = [
    isqrt(dx * dx + dy * dy),
    kitOf(hero)[0]!.range - div(TILE, 2),
  ];
  if (length <= reach) return tileOfSpot(at);
  return tileOfSpot({
    x: hero.x + div(dx * reach, length),
    y: hero.y + div(dy * reach, length),
  });
}

/** By kit: [slot, whether it is called for, the aim tile, and the target it names]. */
export type Plan = readonly [number, boolean, [number, number] | null, Chosen?];

export function appendCast(
  hero: Hero,
  profile: Profile,
  plans: Plan[],
  out: Command[],
): void {
  const { seat } = hero;
  const kit = kitOf(hero);
  const level = levelOf(hero.xp);
  const ready = (slot: number) => {
    const spell = kit[slot]!;
    return (
      !spell.passive &&
      level >= spell.unlock &&
      hero.spells[slot] === 0 &&
      hero.energy >= spell.energy &&
      // A profile without Rally Cry (easy) casts only its first slot.
      (slot === 0 || profile.rally > 0)
    );
  };
  const plan = plans.find(
    ([slot, wanted, aim]) => wanted && aim !== null && ready(slot),
  );
  if (plan === undefined || plan[2] === null) return;
  const [slot, , [x, y], chosen] = plan;
  out.push({ seat, type: "cast", slot, x, y, ...chosen });
}

/** The same robot count and enemy tank search serve both rule sets. Lane waves have a separate unit cap. */
export function nearbyForces(
  world: World,
  hero: Hero,
  mapKind: "lane" | "factory",
) {
  const { seat } = hero;
  const team = teamOf(seat);
  const kit = kitOf(hero);
  let crowd = 0,
    robots = 0,
    owned = 0,
    foes = 0,
    tank: (Spot & { id: number }) | undefined;
  for (const unit of world.units) {
    if (unit.owner === NEUTRAL) continue;
    if (unit.owner === seat && (mapKind === "factory" || unit.lane < 0))
      owned++;
    const ally = teamOf(unit.owner) === team;
    const robot = UNITS[unit.kind].robot;
    if (!ally && robot && near(hero, unit, kit[0]!.radius)) crowd++;
    if (!near(hero, unit, NEAR)) continue;
    if (ally) {
      if (robot) robots++;
      continue;
    }
    foes += unit.hp;
    if (unit.kind === "lightTank") tank ??= unit;
  }
  const room = owned < unitCap(world, seat);
  return { crowd, robots, foes, room, tank };
}
