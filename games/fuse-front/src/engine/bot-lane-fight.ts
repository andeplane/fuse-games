import { heroGun } from "./hero.js";

import { div } from "./math.js";
import { centreOf } from "./move.js";
import { enemyAt } from "./focus.js";
import { upgrades } from "./jungle.js";
import { hideOf } from "./spells.js";
import { unitDamage } from "./waves.js";
import {
  FORT_GUN,
  GRUNT_ARMOUR,
  HERO,
  HEROES,
  TILE,
  TOWER,
  UNITS,
  teamOf,
} from "./tuning.js";
import { NEUTRAL, fortSite, type Hero } from "./world.js";
import { NEAR, type Spot, d2, near, tileOfSpot, lowest } from "./bot-aim.js";
import { trackOf, progress, tileAt } from "./bot-track.js";
import type { LaneTurn } from "./bot-lane.js";

const SWAY = 25;
/** Percent off `Profile.nerve` for each enemy structure its team has razed more than the enemy has, to half of it. */
const LEAD = 10;
const TANKS = 1;
/** A tower's ramped shot over a long siege, in percent of its first (`TOWER.ramp`, `TOWER.rampMax`). */
const RAMPED = 225;

/** A hero's damage a step on heroes, times 1000, and a tower's on the same scale (its shot ramped half way). */
const dps = (hero: Hero) => {
  const gun = heroGun(hero);
  return div(gun.damage * HERO.duel * 10, gun.cooldown);
};
const TOWER_DPS = div(TOWER.damage * 150 * 10, TOWER.cooldown);

/** The indices of the standing enemy lane structures and forts (of `team`'s enemy) whose guns reach (x, y). */
export function guns(
  { map, world }: Pick<LaneTurn, "map" | "world">,
  team: number,
  at: Spot,
  slack = 0,
) {
  const out: number[] = [];
  for (const [index, building] of world.buildings.entries()) {
    const site = map.sites[building.id]!;
    const fort = site.kind === "fort";
    if (building.hp <= 0 || (site.lane < 0 && !fort)) continue;
    if ((fort ? teamOf(site.seat) : site.team) === team) continue;
    const reach = (fort ? FORT_GUN.range : TOWER.range) + slack;
    if (near(at, { x: centreOf(site.x), y: centreOf(site.y) }, reach))
      out.push(index);
  }
  return out;
}

function compareSides(turn: LaneTurn, prey: Hero) {
  const { world, hero, profile, team, allies, rivals } = turn;
  const friends = allies.filter((h) => near(hero, h, NEAR));
  // The longer gun of the pair shoots free while the other closes in: that much off the shorter's hit points.
  const free = (a: Hero, b: Hero) => {
    const reach = HEROES[b.kind].range - HEROES[a.kind].range;
    if (profile.sense < 2 || reach <= 0) return 0;
    return div(div(dps(b) * reach, HEROES[a.kind].speed), 1000);
  };
  // The guns that reach the fight: towers and forts by the prey, and each side's wave robots about its own hero
  // (small arms on a hero).
  const towers = (side: number) => {
    if (profile.sense === 0) return 0;
    const by = side === team ? prey : hero;
    let sum = guns(turn, side, prey).length * TOWER_DPS;
    for (const unit of world.units)
      if (unit.lane >= 0 && teamOf(unit.owner) !== side)
        if (UNITS[unit.kind].robot && near(unit, by, NEAR))
          sum += div(
            unitDamage(unit) * HERO.smallArms * 10,
            UNITS[unit.kind].cooldown,
          );
    return sum;
  };
  const strength = (side: Hero[], guns: number, gap: number) =>
    (side.reduce((sum, h) => sum + h.hp, 0) - gap) *
    (side.reduce((sum, h) => sum + dps(h), 0) + guns);
  const ours = strength(friends, towers(1 - team), free(hero, prey));
  const theirs = strength(rivals, towers(team), free(prey, hero));
  return { ours, theirs };
}

// A hero walking away (its walk leads away from this one: visible motion) out of its gun's reach is let go: at
// the same speed a chase would never close.
function canCatch({ map, hero, range }: LaneTurn, target: Hero) {
  const goal = {
    x: centreOf(target.goal % map.width),
    y: centreOf(div(target.goal, map.width)),
  };
  const fleeing =
    target.goal >= 0 &&
    d2(goal.x, goal.y, hero.x, hero.y) > d2(target.x, target.y, hero.x, hero.y);
  return !fleeing || near(hero, target, range);
}

// 2. A fight with the enemy heroes near.
export function fight(turn: LaneTurn) {
  const { world, hero, profile, attack, rivals, spell, back, lead } = turn;
  const prey = lowest(rivals);
  if (prey !== undefined) {
    const { ours, theirs } = compareSides(turn, prey);
    const engaged =
      hero.focusOf === 1 && rivals.some((h) => h.seat === hero.focus);
    // A team ahead in razed structures presses: its waves are the tougher (`RAZE_WAVES`), so pressing ends it.
    const press = lead > 0 ? LEAD * lead : 0;
    const half = div(profile.nerve, 2);
    const nerve = profile.nerve - (press < half ? press : half);
    const winning = ours * 100 >= theirs * (nerve - (engaged ? SWAY : 0));
    spell(
      winning
        ? "fight"
        : ours * 100 < theirs * (nerve - SWAY)
          ? "flee"
          : "calm",
    );
    const target = engaged
      ? world.heroes.find((h) => h.seat === hero.focus)!
      : prey;
    if (winning && canCatch(turn, target)) return attack(1, target.seat);
    if (rivals.some((h) => near(hero, h, HEROES[h.kind].range + TILE)))
      return back();
  }
}

// 3. Towers.
export function towerCover(turn: LaneTurn) {
  const { map, world, hero, seat, team, gun, allies, close } = turn;
  const outlasts = (index: number) => {
    const building = world.buildings[index]!;
    if (close.length > 0 || !enemyAt(map, world, team, 2, building.id))
      return false;
    const shooter = map.sites[building.id]!.kind === "fort" ? FORT_GUN : TOWER;
    const steps = div(building.hp * gun.cooldown, gun.damage);
    return (
      div(steps * shooter.damage * RAMPED, 10 * shooter.cooldown) < hero.hp * 7
    );
  };
  const covered =
    close.length === 0 && allies.filter((h) => near(hero, h, NEAR)).length > 1;
  const holds = (index: number) => {
    const site = map.sites[world.buildings[index]!.id]!;
    const [sx, sy] = [centreOf(site.x), centreOf(site.y)];
    const tanks = world.units.filter(
      (u) =>
        u.lane >= 0 &&
        teamOf(u.owner) === team &&
        near(u, { x: sx, y: sy }, TOWER.range),
    ).length;
    return tanks >= TANKS || covered || outlasts(index);
  };
  const threats = guns(turn, team, hero, TILE);
  const aimed = (index: number) => {
    const building = world.buildings[index]!;
    return building.aimOf === 1 && building.aim === seat && !outlasts(index);
  };
  const retreat = threats.some((index) => aimed(index) || !holds(index));
  return { holds, outlasts, retreat };
}

type CanEngage = (index: number) => boolean;

// 4. A teammate's fight on its own half (nearer the ally's fort than any enemy fort), within its awareness, while
// it has no fight of its own it declined and the ally stands where it may stand itself.
export function helpAlly(turn: LaneTurn, holds: CanEngage) {
  const { map, world, hero, profile, team, out, walk, foes, allies, rivals } =
    turn;
  const fortD = (seat: number, at: Spot) => {
    const site = fortSite(map, seat);
    return d2(at.x, at.y, centreOf(site.x), centreOf(site.y));
  };
  for (const ally of profile.aware > 0 && rivals.length === 0 ? allies : []) {
    if (ally === hero || !near(hero, ally, profile.aware * TILE)) continue;
    if (!foes.some((h) => h.cloak === 0 && near(ally, h, NEAR))) continue;
    const theirs = world.players.filter((p) => p.team !== team);
    if (theirs.some((p) => fortD(p.seat, ally) < fortD(ally.seat, ally)))
      continue;
    if (guns(turn, team, ally, TILE).some((i) => !holds(i))) continue;
    const before = out.length;
    walk(...tileOfSpot(ally), true);
    if (out.length > before) return out;
  }
}

// 5. A last hit, as `combat.ts` counts it; a unit it already chases stays its target a little further out, so a
// quick thinker doesn't drop the chase.
export function lastHit(turn: LaneTurn) {
  const { map, world, hero, profile, team, range, gun, attack } = turn;
  const armoured = upgrades(map, world, 1 - team).armour;
  let finish = -1,
    finishHp = 0;
  for (const unit of world.units) {
    const reach =
      range + (hero.focusOf === 0 && hero.focus === unit.id ? 3 : 1) * TILE;
    if (unit.owner === NEUTRAL || teamOf(unit.owner) === team) continue;
    if (!near(hero, unit, reach)) continue;
    let shot = div(gun.damage * hideOf(world, unit, 1 - team), 100);
    if (armoured && unit.kind === "grunt" && unit.lane >= 0)
      shot = div(shot * (100 - GRUNT_ARMOUR), 100);
    if (
      unit.hp * 100 <= shot * profile.lastHit &&
      (finish < 0 || unit.hp < finishHp)
    )
      [finish, finishHp] = [unit.id, unit.hp];
  }
  if (finish >= 0) return attack(0, finish);
}

// 6. A siege.
export function siege(turn: LaneTurn, holds: CanEngage) {
  const { map, world, hero, team, range, attack, spell } = turn;
  for (const [index, building] of world.buildings.entries()) {
    if (!enemyAt(map, world, team, 2, building.id)) continue;
    const site = map.sites[building.id]!;
    if (
      near(hero, { x: centreOf(site.x), y: centreOf(site.y) }, range + TILE) &&
      holds(index)
    ) {
      spell("siege");
      return attack(2, building.id);
    }
  }
}

// 7. More heroes standing than the enemy: the structure nearest the team, from a lane 4 tiles short of it once two
// stand together (or a lone hero outlasts it), else just outside a tower's reach to gather.
// It counts the enemy heroes it can see: a cloaked one may be about, as a player would risk.
export function group(turn: LaneTurn, outlasts: CanEngage) {
  const { map, world, team, walk, foes, allies } = turn;
  if (allies.length > foes.filter((h) => h.cloak === 0).length) {
    const mean = (of: (h: Hero) => number) =>
      div(
        allies.reduce((sum, h) => sum + of(h), 0),
        allies.length,
      );
    const [cx, cy] = [mean((h) => h.x), mean((h) => h.y)];
    // The same for every hero of the team, so they all pick the same spot.
    // Within half of `NEAR` of the mean, so any two of them stand within `NEAR` of each other (rule 3's cover).
    const gathered =
      allies.filter((h) => near(h, { x: cx, y: cy }, div(NEAR, 2))).length > 1;
    const short =
      gathered || allies.length === 1 ? 4 * TILE : TOWER.range + 2 * TILE;
    let goal: [number, number] | undefined,
      bestD = -1;
    for (const [index, building] of world.buildings.entries()) {
      const aim = enemyAt(map, world, team, 2, building.id);
      if (!aim || (allies.length === 1 && !outlasts(index))) continue;
      const d = d2(aim.x, aim.y, cx, cy);
      if (bestD >= 0 && d >= bestD) continue;
      let spotD = -1;
      for (const each of map.lanes) {
        const along = trackOf(each, team);
        const spot = tileAt(along, progress(along, aim.x, aim.y) - short);
        const e = d2(centreOf(spot[0]), centreOf(spot[1]), aim.x, aim.y);
        if (spotD < 0 || e < spotD) [goal, spotD, bestD] = [spot, e, d];
      }
    }
    if (goal) return walk(...goal, true);
  }
}
