import { alive, award, levelOf } from "./hero.js";
import { lastHit } from "./gold.js";
import { guardOf } from "./shop.js";
import type { GameMap } from "./map.js";
import { waveHp } from "./waves.js";
import { div } from "./math.js";
import { FLARE } from "./move.js";
import { KILL_XP, SENTRY_DECAY, UNITS, teamOf } from "./tuning.js";
import { NEUTRAL, type Hero, type Unit, type World } from "./world.js";
import { KITS, DROP_HP, kitOf, scaled, MINE_FUSE } from "./spell-kit.js";

const MINE = KITS.vix[2]!;

export const within = (a: Spot, b: Spot, r: number): boolean =>
  (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) <= r * r;
export interface Spot {
  x: number;
  y: number;
}

/** A unit's most hit points: its wave's (`waves.ts`), or an Orbital Drop tank's while it is above a factory tank's. */
export const unitMax = (unit: Unit): number =>
  unit.wave > 0
    ? waveHp(unit.kind, unit.wave)
    : unit.hp > UNITS[unit.kind].hp
      ? DROP_HP
      : UNITS[unit.kind].hp;

/** Removes the units at 0 hit points in id order, each a death that earns `killer`'s hero its XP and gold (none for -1). */
export function bury(map: GameMap, world: World, killer: number): void {
  world.units = world.units.filter((unit) => {
    if (unit.hp > 0) return true;
    const { id, kind, owner, x, y } = unit;
    world.events.push({ type: "death", id, kind, owner, x, y });
    if (killer < 0) return false;
    award(map, world, killer, teamOf(owner), x, y, KILL_XP[kind]);
    // A spell or mine is its hero's own killing blow (`gold.ts`).
    lastHit(world, killer, kind, owner);
    return false;
  });
}

/**
 * The start of a step: spell cooldowns and statuses count down, an expired FLARE releases the robots it drew, and
 * sentries burn out.
 */
export function tickSpells(map: GameMap, world: World): void {
  const down = (left: number): number => (left > 0 ? left - 1 : 0);
  for (const hero of world.heroes) {
    hero.spells = hero.spells.map(down);
    [hero.cloak, hero.blitz] = [down(hero.cloak), down(hero.blitz)];
    if (hero.flareLeft > 0 && --hero.flareLeft === 0) {
      hero.flare = -1;
      for (const unit of world.units)
        if (unit.owner === hero.seat && unit.goal === FLARE) unit.goal = -1;
    }
  }
  world.fortified = world.fortified.map(down);
  world.overclock = world.overclock.map(down);
  for (const unit of world.units) {
    if (unit.stun > 0) unit.stun--;
    if (unit.rally > 0) unit.rally--;
    // A camp's neutral guards (`jungle.ts`) never burn out.
    if (unit.kind === "sentry" && unit.owner !== NEUTRAL)
      if (world.step % SENTRY_DECAY === 0) unit.hp--;
  }
  bury(map, world, -1);
}

function coveredBy(
  hero: Hero,
  victim: Hero | Unit,
  team: number,
  inside: boolean,
): boolean {
  if (teamOf(hero.seat) !== team) return false;
  return "seat" in victim
    ? victim.seat === hero.seat
    : !UNITS[victim.kind].robot && inside;
}

/**
 * The percent of a hit's damage a hero or unit of `team` takes: IRON HIDE takes off a living teammate's best cover
 * (a hero's own hide, or any within its radius for a vehicle), and SPOTTER adds a living enemy's best within its
 * radius; a hero's items and SHIELD then cut it (`guardOf`). `spotOnly` gives just the SPOTTER part (0 when no enemy
 * spots it), for the view.
 */
export function hideOf(
  world: World,
  victim: Hero | Unit,
  team: number,
  spotOnly = false,
): number {
  let hide = 0,
    spot = 0;

  for (const hero of world.heroes) {
    if (!alive(hero)) continue;
    const friend = teamOf(hero.seat) === team;

    const level = levelOf(hero.xp);
    for (const each of kitOf(hero)) {
      if (!each.passive || level < each.unlock) continue;
      const { power } = scaled(each, level);
      const inside = within(victim, hero, each.radius);
      if (each.effect === "ironHide" && coveredBy(hero, victim, team, inside))
        hide = most(hide, power);
      if (each.effect === "spotter" && !friend && inside)
        spot = most(spot, power);
    }
  }
  if (spotOnly) return spot;
  // A hero's items' armour and its SHIELD cut what is left (`shop.ts`).
  const taken = 100 - hide + spot;
  return "seat" in victim ? div(taken * guardOf(victim), 100) : taken;
}

/**
 * After movement: an armed STICKY MINE sticks to the first enemy tank (by id) within its radius, and a stuck one
 * rides its tank and goes off when its fuse ends, for its layer's current `damage`; a spent one goes. A mine whose
 * tank died or changed sides fizzles.
 */
export function tickMines(map: GameMap, world: World): void {
  const kept = [];
  for (const mine of world.mines) {
    const enemy = (unit: Unit) => teamOf(unit.owner) !== teamOf(mine.owner);
    mine.life--;
    if (mine.stuck < 0) {
      if (mine.life <= 0) continue;
      const tank = world.units.find(
        (u) =>
          u.kind === "lightTank" && enemy(u) && within(u, mine, MINE.radius),
      );
      if (tank !== undefined)
        Object.assign(mine, {
          stuck: tank.id,
          life: MINE_FUSE,
          x: tank.x,
          y: tank.y,
        });
      kept.push(mine);
      continue;
    }
    const tank = world.units.find((u) => u.id === mine.stuck);
    if (tank === undefined || !enemy(tank)) continue;
    [mine.x, mine.y] = [tank.x, tank.y];
    if (mine.life > 0) {
      kept.push(mine);
      continue;
    }
    const layer = world.heroes.find((each) => each.seat === mine.owner)!;
    const { damage } = scaled(MINE, levelOf(layer.xp));
    tank.hp -= div(damage * hideOf(world, tank, teamOf(tank.owner)), 100);
    world.events.push({ type: "mine", seat: mine.owner, x: tank.x, y: tank.y });
    bury(map, world, mine.owner);
  }
  world.mines = kept;
}
export const most = (a: number, b: number): number => (a > b ? a : b);
