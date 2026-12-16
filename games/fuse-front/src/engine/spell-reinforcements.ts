/** Summons and hijacks both use the same cap on units outside waves. */
import { DIRS, openTile } from "./flow.js";
import { centreOf, tileOf } from "./move.js";
import { UNITS, teamOf } from "./tuning.js";
import { unitCap, type World } from "./world.js";
import { DROP_HP, SENTRIES_PER_HERO } from "./spell-kit.js";
import {
  type CastEffect,
  type Impact,
  spotOf,
  choose,
  unitTargets,
} from "./spell-targets.js";

function hasUnitCapacity(world: World, seat: number): boolean {
  // Lane waves have their own cap.
  let owned = 0;
  for (const unit of world.units)
    if (unit.owner === seat && unit.lane < 0) owned++;
  return owned < unitCap(world, seat);
}

export function dropUnit(
  { map, world, hero }: CastEffect,
  kind: "lightTank" | "sentry",
): Impact {
  if (!hasUnitCapacity(world, hero.seat)) return "refused";
  if (
    kind === "sentry" &&
    world.units.filter(
      (unit) => unit.owner === hero.seat && unit.kind === "sentry",
    ).length >= SENTRIES_PER_HERO
  )
    return "refused";
  const [fx, fy] = DIRS[hero.facing]!;
  const [hx, hy] = [tileOf(hero.x), tileOf(hero.y)];
  let [tx, ty] = [hx + fx, hy + fy];
  // The faced tile must be open and, across a diagonal, reachable without cutting a rock's corner.
  const reachable =
    openTile(map, tx, ty) &&
    (fx === 0 || fy === 0 || (openTile(map, tx, hy) && openTile(map, hx, ty)));
  if (!reachable) [tx, ty] = [hx, hy];
  const impact = { x: centreOf(tx), y: centreOf(ty) };
  world.units.push({
    id: world.nextId++,
    kind,
    owner: hero.seat,
    ...impact,
    hp: kind === "lightTank" ? DROP_HP : UNITS[kind].hp,
    cooldown: 0,
    goal: -1,
    stun: 0,
    rally: 0,
    lane: -1,
    wave: 0,
  });
  return impact;
}

export function hijack({
  world,
  hero,
  aim,
  spell,
  chosen,
}: CastEffect): Impact {
  const { seat } = hero,
    team = teamOf(seat);
  if (!hasUnitCapacity(world, seat)) return "refused";
  // A wave's tank belongs to its lane. Only a drop or a factory tank can be taken.
  const tanks = unitTargets(
    world,
    (unit) =>
      teamOf(unit.owner) !== team && unit.kind === "lightTank" && unit.lane < 0,
  );
  const target = choose(hero, aim, spell, tanks, chosen);
  if (target === undefined) return "refused";
  const impact = spotOf(target);
  Object.assign(target.at, {
    owner: seat,
    goal: -1,
    stun: 0,
    rally: 0,
    lane: -1,
    wave: 0,
  });
  return impact;
}
