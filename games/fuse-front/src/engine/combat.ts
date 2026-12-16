/**
 * Combat, between goals and movement in a step. Every unit, living hero, turret and fort a seat holds takes the
 * nearest enemy in range: an enemy unit or hero, a turret held by the other team, or an enemy fort (factories are
 * captured, never shot; a fort's gun shoots only units and heroes). Ties go to units, then heroes, then buildings,
 * then the lower id. Targets are picked from where everything stood when the phase began and shots are instant hits
 * applied together, so the order units fire in cannot change who hits what.
 *
 * - A hero told to `attack` (`focus.ts`) shoots that target first whenever it is in range.
 * - A shooter fires when its cooldown is 0 and then waits its kind's `cooldown` steps; the timer counts down every step.
 * - A unit with a target in range stands still to fight (`moveUnits` skips its seek), even while reloading. A hero
 *   shoots whether it stands or walks; its shot splashes every other enemy unit within `HERO.splash` of the target,
 *   and robots' small arms do only `HERO.smallArms` percent to it. A hero's shot on an enemy hero does `HERO.duel`
 *   percent. A hero that shoots or is hit is not calm.
 * - A wave unit's shot grows with its wave (`waves.ts`). A robot within `AURA_RADIUS` of its owner's living hero does
 *   `AURA_DAMAGE` percent damage. Spells (`spells.ts`): a
 *   stunned unit holds fire, a rallied one reloads faster, IRON HIDE cuts the damage a covered hero or vehicle takes,
 *   and no gun picks a CLOAKed hero.
 * - A kill is credited to the owner of the first shot (in shooter order: units by id, heroes by seat, turrets) that hit
 *   the victim this step, and its XP goes to the killing team's heroes near it (`award`), a razed lane structure's
 *   too (`STRUCTURE_XP`). A unit's killing blow, for gold, is the first hero's shot that hit
 *   it this step; a hero's hit on a hero counts toward an assist, and a razed lane structure pays its razer's team
 *   (`gold.ts`).
 * - Lane towers and gates (`towers.ts`) pick and ramp their own way, and a protected structure is never picked.
 * - Units at 0 hit points are removed, in id order; heroes at 0 wait to respawn (`hero.ts`). A turret or fort at 0
 *   stays as a ruin: it neither fires nor is targeted, and a team whose last fort falls loses (`winnerOf`).
 */
import { indexCombatTargets, type Target } from "./combat-targets.js";
import { alive, award, facingOf, fell, heroGun } from "./hero.js";
import type { GameMap } from "./map.js";
import { div } from "./math.js";
import { RALLY_PERCENT, hideOf } from "./spells.js";
import { centreOf } from "./move.js";
import { laneMap, unitDamage } from "./waves.js";
import { aggro, rampUp, shielded } from "./towers.js";
import { upgrades } from "./jungle.js";
import { hurtBy, lastHit, towerGold } from "./gold.js";
import {
  AURA_DAMAGE,
  AURA_RADIUS,
  FORT_GUN,
  GRUNT_ARMOUR,
  HERO,
  KILL_XP,
  STRUCTURE_XP,
  TOWER,
  TURRET,
  UNITS,
  teamOf,
} from "./tuning.js";
import {
  NEUTRAL,
  NO_WINNER,
  ownerOf,
  winnerOf,
  type Mark,
  type Unit,
  type Hero,
  type Building,
  type World,
} from "./world.js";

interface Shooter extends Target {
  unit?: Unit;
  hero?: Hero;
  building?: Building;
  fort?: boolean;
  tower?: boolean;
}

/** Who can fire is fixed at the start of the phase. Keep the model reference with its target. */
function shooters(map: GameMap, world: World): Shooter[] {
  // Units first, in order, so `targets[index]` is `world.units[index]`'s.
  const targets: Shooter[] = world.units.map((unit, index) => {
    const from = target("unit", unit.id, unit, unit.owner, index);
    from.unit = unit;
    return from;
  });
  for (const [index, hero] of world.heroes.entries())
    if (alive(hero))
      targets.push({
        ...target("hero", hero.seat, hero, hero.seat, index),
        hero,
        hidden: hero.cloak > 0,
      });
  for (const [index, building] of world.buildings.entries()) {
    const site = map.sites[building.id]!;
    const owner = ownerOf(map, world, building);
    if (building.hp <= 0 || owner === NEUTRAL) continue;
    if (site.kind !== "turret" && site.kind !== "fort") continue;
    const [x, y] = [centreOf(site.x), centreOf(site.y)];
    // A protected structure (`towers.ts`) still shoots, but no gun picks it.
    targets.push({
      ...target("building", building.id, { x, y }, owner, index),
      building,
      fort: site.kind === "fort",
      tower: site.lane >= 0,
      hidden: shielded(map, world, building),
    });
  }
  return targets;
}

const target = (
  of: Mark["of"],
  id: number,
  { x, y }: Pick<Mark, "x" | "y">,
  owner: number,
  index: number,
): Shooter => ({
  of,
  id,
  x,
  y,
  team: teamOf(owner),
  owner,
  index,
  taken: 0,
  killer: -1,
  striker: -1,
});

const mark = ({ of, id, x, y }: Mark): Mark => ({ of, id, x, y });

interface Round {
  map: GameMap;
  world: World;
  index: ReturnType<typeof indexCombatTargets>;
  engaged: Set<number>;
  heroes: Set<number>;
  duels: [Target, Target][];
  armoured: boolean[];
}

function victimOf(
  { world, index: { held, nearest } }: Round,
  from: Shooter,
  range: number,
): Target | undefined {
  const { hero, unit, building, fort, tower } = from;
  // A hero shoots its focus (`focus.ts`) before anything nearer while it is in range; a tower keeps its target, else
  // takes the nearest unit, else the nearest hero (`towers.ts`).
  // A camp's neutral guards (`jungle.ts`) and the waves leave each other alone, and no structure shoots a guard.
  const guard = from.team < 0;
  const wave = unit !== undefined && unit.lane >= 0;
  const fits = (each: Target): boolean =>
    guard
      ? each.of === "hero" ||
        (each.of === "unit" && world.units[each.index]!.lane < 0)
      : (each.team >= 0 || (!wave && building === undefined)) &&
        (!fort || each.of !== "building");
  return tower
    ? (held(from, { of: building!.aimOf, id: building!.aim }, range) ??
        nearest(
          from,
          range,
          (each) => each.of === "hero" || (each.of === "unit" && fits(each)),
          true,
        ))
    : ((hero && held(from, { of: hero.focusOf, id: hero.focus }, range)) ??
        nearest(from, range, fits));
}

/** A held robot factory armours its team's wave grunts against guns (`jungle.ts`). */
function armour(
  { armoured }: Round,
  struck: Unit,
  team: number,
  damage: number,
): number {
  return struck.kind === "grunt" && struck.lane >= 0 && armoured[team]
    ? div(damage * (100 - GRUNT_ARMOUR), 100)
    : damage;
}

/** Whether a unit stands in its owner's hero's aura. */
function inAura(world: World, from: Target): boolean {
  const hero = world.heroes.find((each) => each.seat === from.owner);
  if (hero === undefined || !alive(hero)) return false;
  const dx = hero.x - from.x,
    dy = hero.y - from.y;
  return dx * dx + dy * dy <= AURA_RADIUS * AURA_RADIUS;
}

/** A shot lands: its damage counts at the end of the phase, and a hero hit is no longer calm. */
function hit(world: World, victim: Target, from: Target, damage: number): void {
  victim.taken += damage;
  if (victim.killer < 0) victim.killer = from.owner;
  if (from.of === "hero" && victim.striker < 0) victim.striker = from.owner;
  if (victim.of !== "hero") return;
  const struck = world.heroes[victim.index]!;
  struck.quiet = 0;
  if (from.of === "hero") hurtBy(struck, from.owner);
}

function heroFire(
  round: Round,
  from: Shooter,
  victim: Target,
  hero: Hero,
  damage: number,
) {
  const {
    world,
    index: { splash: splashTargets },
  } = round;
  hero.facing = facingOf(victim.x - hero.x, victim.y - hero.y, hero.facing);
  hero.quiet = 0;
  // The splash: every other enemy unit near the target, in id order, takes part of the shot.
  const splash = div(damage * HERO.splashPercent, 100);
  for (const near of splashTargets(victim, from)) {
    const struck = world.units[near.index]!;
    const share = div(splash * hideOf(world, struck, near.team), 100);
    hit(world, near, from, armour(round, struck, near.team, share));
  }
}

function damageTaken(
  round: Round,
  from: Shooter,
  victim: Target,
  damage: number,
  siege: number,
): number {
  const { world } = round;
  const { unit, hero } = from;
  const robot = unit !== undefined && UNITS[unit.kind].robot;
  if (victim.of === "building") damage = div(damage * siege, 100);
  else {
    const struck = (victim.of === "hero" ? world.heroes : world.units)[
      victim.index
    ]!;
    if (victim.of === "hero" && robot)
      damage = div(damage * HERO.smallArms, 100);
    if (victim.of === "hero" && hero !== undefined)
      damage = div(damage * HERO.duel, 100);
    damage = div(damage * hideOf(world, struck, victim.team), 100);
    if (victim.of === "unit")
      damage = armour(round, world.units[victim.index]!, victim.team, damage);
  }
  return damage;
}

function fire(
  round: Round,
  from: Shooter,
  victim: Target,
  stats: { damage: number; cooldown: number; siege: number },
): void {
  const { map, world, duels } = round,
    { unit, hero, building, tower } = from;
  const shooter = unit ?? hero ?? building!;
  shooter.cooldown =
    unit !== undefined && unit.rally > 0
      ? div(stats.cooldown * 100, 100 + RALLY_PERCENT)
      : stats.cooldown;
  let damage = unit !== undefined ? unitDamage(unit) : stats.damage;
  const robot = unit !== undefined && UNITS[unit.kind].robot;
  if (robot && inAura(world, from)) damage = div(damage * AURA_DAMAGE, 100);
  if (hero !== undefined) heroFire(round, from, victim, hero, damage);
  if (tower) damage = rampUp(building!, victim, damage);
  if (hero !== undefined && victim.of === "hero") duels.push([from, victim]);
  // On a lane map a hero brings structures down at `TOWER.heroSiege` percent (`towers.ts`).
  const siege = hero && laneMap(map) ? TOWER.heroSiege : stats.siege;
  damage = damageTaken(round, from, victim, damage, siege);
  hit(world, victim, from, damage);
  world.events.push({
    type: "shot",
    from: mark(from),
    to: mark(victim),
    damage,
  });
}

function engage(round: Round, from: Shooter): void {
  const { engaged, heroes } = round;
  const { unit, hero, building, tower, fort } = from;
  const shooter = unit ?? hero ?? building!;
  const stats = unit
    ? UNITS[unit.kind]
    : hero
      ? heroGun(hero)
      : { ...(fort ? FORT_GUN : tower ? TOWER : TURRET), siege: 100 };
  if (shooter.cooldown > 0) shooter.cooldown--;
  // A stunned unit neither shoots nor stands to fight.
  if (unit !== undefined && unit.stun > 0) return;
  const victim = victimOf(round, from, stats.range);
  // A tower with nothing to shoot lets its target go: the next one starts a new ramp.
  if (victim === undefined && tower)
    [building!.aimOf, building!.aim, building!.ramp] = [-1, -1, 0];
  if (victim === undefined) return;
  if (unit !== undefined) engaged.add(unit.id);
  if (hero !== undefined) heroes.add(hero.seat);
  if (shooter.cooldown > 0) return;
  fire(round, from, victim, stats);
}

function settle(round: Round, targets: Target[]): void {
  const { world, map, engaged } = round;
  // Deaths first, then XP, so a hero that falls this step earns no assist from it.
  const kills: number[][] = [];
  for (const { of, index, taken, killer } of targets) {
    if (taken === 0 || of === "unit") continue;
    if (of === "building") {
      const building = world.buildings[index]!;
      building.hp = taken >= building.hp ? 0 : building.hp - taken;
      if (building.hp > 0) continue;
      Object.assign(building, { cooldown: 0, aimOf: -1, aim: -1, ramp: 0 });
      const site = map.sites[building.id]!;
      const kind = site.kind;
      // A razed lane tower or gate pays its razer's team (`gold.ts`), and its XP those near it.
      if (site.lane >= 0) {
        towerGold(world, killer, site.tier);
        const [x, y] = [centreOf(site.x), centreOf(site.y)];
        kills.push([killer, site.team, x, y, STRUCTURE_XP[site.tier]!]);
      }
      world.events.push({ type: "destroyed", building: building.id, kind });
      continue;
    }
    const hero = world.heroes[index]!;
    if (taken < hero.hp) {
      hero.hp -= taken;
      continue;
    }
    const { seat, x, y } = hero;
    kills.push([killer, teamOf(seat), x, y, fell(world, hero, killer)]);
  }
  world.units = world.units.filter((unit, index) => {
    const { taken, killer, striker } = targets[index]!;
    unit.hp -= taken;
    if (unit.hp > 0) return true;
    const { id, kind, owner, x, y } = unit;
    world.events.push({ type: "death", id, kind, owner, x, y });
    kills.push([killer, teamOf(owner), x, y, KILL_XP[kind]]);
    if (striker >= 0) lastHit(world, striker, kind, owner);
    engaged.delete(id);
    return false;
  });
  for (const [killer, team, x, y, xp] of kills)
    award(map, world, killer!, team!, x!, y!, xp!);
  world.winner = winnerOf(map, world.players, world.buildings);
  if (world.winner !== NO_WINNER)
    world.events.push({ type: "won", winner: world.winner });
}

/**
 * Fires every ready shooter and applies the result; returns the ids of units that stand to fight this step and the
 * seats of heroes with an enemy in range.
 */
export function fight(
  map: GameMap,
  world: World,
): { engaged: Set<number>; heroes: Set<number> } {
  const engaged = new Set<number>();
  const heroes = new Set<number>();
  const targets = shooters(map, world);
  const index = indexCombatTargets(map, targets);
  /** Hero shots that hit an enemy hero this step: the shooter and the victim, for the towers' aggro. */
  const duels: [Target, Target][] = [];
  const armoured = [0, 1].map(
    (team) => laneMap(map) && upgrades(map, world, team).armour,
  );
  const round = { map, world, index, engaged, heroes, duels, armoured };
  for (const from of targets) engage(round, from);
  aggro(map, world, duels);
  settle(round, targets);
  return { engaged, heroes };
}
