import { alive, heroMaxHp } from "./hero.js";
import type { GameMap } from "./map.js";
import { centreOf } from "./move.js";
import { AIM_SLACK, teamOf } from "./tuning.js";
import {
  MARKS,
  ownerOf,
  siteHp,
  type Building,
  type Hero,
  type Unit,
  type World,
} from "./world.js";
import type { Spell } from "./spell-kit.js";
import { type Spot, within, unitMax } from "./spell-status.js";

export type Target =
  | { of: "unit"; at: Unit }
  | { of: "hero"; at: Hero }
  | { of: "building"; at: Building; x: number; y: number };

/** Where a target stands, copied. */
export function spotOf(target: Target): Spot {
  const { x, y } = target.of === "building" ? target : target.at;
  return { x, y };
}

/** A chosen target: its `MARKS` index and id (a unit's id, a hero's seat, a building's site id). */
export interface Chosen {
  of: number;
  id: number;
}

const idOf = (target: Target): number =>
  target.of === "unit"
    ? target.at.id
    : target.of === "hero"
      ? target.at.seat
      : target.at.id;

/**
 * A `unit` spell's target among `candidates` (units, heroes, buildings, each in id order): the `chosen` one when
 * given, if it is among them within `range` (plus `AIM_SLACK`) of the hero; else the one nearest the aim within
 * `range` of the hero and `radius` of the aim, the first listed winning a tie.
 */
export function choose(
  hero: Hero,
  aim: Spot,
  spell: Spell,
  candidates: readonly Target[],
  chosen?: Chosen,
): Target | undefined {
  if (chosen !== undefined) {
    const target = candidates.find(
      (each) => each.of === MARKS[chosen.of] && idOf(each) === chosen.id,
    );
    if (target === undefined) return;
    const at = target.of === "building" ? target : target.at;
    return within(at, hero, spell.range + AIM_SLACK) ? target : undefined;
  }
  let best: Target | undefined,
    bestD = 0;
  for (const each of candidates) {
    const { x, y } = each.of === "building" ? each : each.at;
    if (!within({ x, y }, hero, spell.range)) continue;
    if (!within({ x, y }, aim, spell.radius)) continue;
    const d = (x - aim.x) * (x - aim.x) + (y - aim.y) * (y - aim.y);
    if (best === undefined || d < bestD) [best, bestD] = [each, d];
  }
  return best;
}

export function unitTargets(
  world: World,
  eligible: (unit: Unit) => boolean,
): Target[] {
  return world.units.filter(eligible).map((at) => ({ of: "unit", at }));
}

/** REPAIR BEAM's candidates: the team's hurt units, living heroes and buildings (a ruined turret, never a ruined fort). */
export function mends(
  map: GameMap,
  world: World,
  team: number,
  units: readonly Target[],
): Target[] {
  const heroes = world.heroes
    .filter((h) => teamOf(h.seat) === team && alive(h))
    .map((at): Target => ({ of: "hero", at }));
  const buildings = world.buildings.flatMap((at): Target[] => {
    const site = map.sites[at.id]!;
    const owner = ownerOf(map, world, at);
    if (owner < 0 || teamOf(owner) !== team) return [];
    // A lane's towers and gates (`towers.ts`) stay down once destroyed, like a fort.
    if (at.hp === 0 && (site.kind === "fort" || site.lane >= 0)) return [];
    return [{ of: "building", at, x: centreOf(site.x), y: centreOf(site.y) }];
  });
  return [...units, ...heroes, ...buildings].filter(
    (each) => each.at.hp < mostHp(map, each),
  );
}

/** The most hit points a REPAIR BEAM target can have. */
export function mostHp(map: GameMap, target: Target): number {
  if (target.of === "unit") return unitMax(target.at);
  if (target.of === "hero") return heroMaxHp(target.at);
  return siteHp(map.sites[target.at.id]!);
}

export interface CastEffect {
  map: GameMap;
  world: World;
  hero: Hero;
  spell: Spell;
  tx: number;
  ty: number;
  aim: Spot;
  chosen: Chosen | undefined;
  duration: number;
  power: number;
  damage: number;
}

/** The cast event lands on the effect's target, or on the caster's original position. */
export type Impact = Spot | "origin" | "refused";
