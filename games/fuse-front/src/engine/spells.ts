/**
 * Spells: a hero's four slots (Q, W, E, R) come from its kind's kit, a table of plain data, so another hero is a new
 * row of `KITS` with effects drawn from `SPELL_EFFECTS`. `cast(slot, x, y)` (`step.ts`) spends energy and starts the
 * slot's cooldown when the hero is alive, has the level, the energy and a ready slot, and the spell finds what it
 * needs; anything else does nothing and spends nothing. A spell's `targeting` says what the aim tile means: `self`
 * ignores it; `point` aims at the tile, refused beyond `range` (plus `AIM_SLACK`) of the hero; `unit` acts on the chosen target
 * (`Chosen`, within `range` plus `AIM_SLACK`), or without one on what stands nearest the aim
 * tile, within `radius` of it and `range` of the hero (a tie goes to units, then heroes, then buildings, then the
 * lower id).
 *
 * Brick, frontline:
 * - SHOCKWAVE: enemy units within its radius take `damage` (less IRON HIDE's share); the robots among them are also stunned (no shooting or
 *   seeking) and knocked back one tile. Units it kills die at once, credited to the caster.
 * - RALLY CRY: friendly robots within its radius reload `power` percent faster and walk `RALLY_SPEED` percent faster
 *   while it lasts.
 * - IRON HIDE (passive): the hero and friendly vehicles within its radius take `power` percent less damage.
 * - ORBITAL DROP: a heavily armoured light tank (`DROP_HP` hit points) joins the owner's army on the tile the hero
 *   faces, or its own when that tile is blocked or lies across a rock's corner. It counts toward the owner's
 *   `unitCap` like any unit, so a player at the cap cannot cast it (nothing is spent).
 *
 * Vix, infiltrator:
 * - SNIPE (unit): an enemy unit or uncloaked hero takes `damage`; a tank takes `power` percent of it.
 * - CLOAK: for its duration nothing picks Vix as a target (guns or SNIPE), and a flag Vix takes raises no alert.
 * - STICKY MINE (point): a charge on the aim tile (an open one in range) that lasts its
 *   duration. The first enemy tank within its radius carries it off, and `MINE_FUSE` steps later it does `damage` to
 *   that tank. A seat keeps `MINES_PER_HERO`; laying another removes its oldest.
 * - HIJACK (unit): an enemy light tank changes sides to Vix's owner, unless that owner is at its `unitCap`.
 *
 * Rivet, engineer:
 * - REPAIR BEAM (unit): a damaged friendly unit, hero or building heals `power` hit points, up to its most. A ruined
 *   turret in a sector the team holds counts, and stands again with what it healed; a ruined fort never does.
 * - TURRET DROP: a sentry (`UNITS.sentry`) on the faced tile, placed as ORBITAL DROP's tank. It never moves and burns
 *   out (`SENTRY_DECAY`); it counts toward the `unitCap`, and a seat keeps at most `SENTRIES_PER_HERO`.
 * - FORTIFY FLAG: the team's flag of the sector Rivet stands in, within its radius, cannot change hands while it lasts.
 * - OVERCLOCK (level 6): the team's factories build at `power` percent of their rate while it lasts.
 *
 * Tally, scout:
 * - DASH (point): up to `range` toward the aim tile (along its facing when aimed at its own), stopping at a wall.
 *   Heroes are never stunned, so there is nothing for it to break.
 * - FLARE (point): marks the aim tile for its duration; the owner's robots on PUSH make for it (`move.ts`).
 * - SPOTTER (passive): enemy units and heroes within its radius take `power` percent more damage.
 * - BLITZ (level 6): for its duration the owner's robots in the sector Tally stands in walk `BLITZ_SPEED` percent
 *   faster (`move.ts`). A flag falls the step a robot reaches it, so faster walking is faster capture.
 *
 * Durations, powers and damage grow by their `PerLevel` amount for each level above 1. Timers count down at the start
 * of each step, so a cast made on step N is ready again on step N + cooldown.
 */
import { DIRS, openTile } from "./flow.js";
import { alive, award, fell, levelOf } from "./hero.js";
import { hurtBy } from "./gold.js";
import { spellCooldown } from "./shop.js";
import type { GameMap } from "./map.js";
import { div, isqrt } from "./math.js";
import { FLARE, centreOf, settle, tileOf } from "./move.js";
import { AIM_SLACK, UNITS, teamOf } from "./tuning.js";
import { NEUTRAL, type Hero, type World } from "./world.js";
import {
  type SpellEffect,
  kitOf,
  scaled,
  rankedCooldown,
  MINES_PER_HERO,
} from "./spell-kit.js";
import { within, hideOf, bury, most } from "./spell-status.js";
import {
  type CastEffect,
  type Impact,
  type Chosen,
  type Target,
  spotOf,
  choose,
  mends,
  unitTargets,
  mostHp,
} from "./spell-targets.js";
import { dropUnit, hijack } from "./spell-reinforcements.js";

function shockwave({
  map,
  world,
  hero,
  spell,
  duration,
  power,
  damage,
}: CastEffect): void {
  const team = teamOf(hero.seat);
  for (const unit of world.units) {
    const foe = teamOf(unit.owner);
    if (foe === team || !within(unit, hero, spell.radius)) continue;
    unit.hp -= div(damage * hideOf(world, unit, foe), 100);
    if (!UNITS[unit.kind].robot) continue;
    unit.stun = most(unit.stun, duration);
    let dx = unit.x - hero.x,
      dy = unit.y - hero.y;
    const length = isqrt(dx * dx + dy * dy);
    const [ex, ey] = DIRS[unit.id % DIRS.length]!;
    if (length === 0) [dx, dy] = [ex * power, ey * power];
    else [dx, dy] = [div(dx * power, length), div(dy * power, length)];
    [unit.x, unit.y] = settle(map, unit.x, unit.y, unit.x + dx, unit.y + dy);
  }
}

function snipe({
  map,
  world,
  hero,
  spell,
  aim,
  chosen,
  power,
  damage,
}: CastEffect): Impact {
  const seat = hero.seat;
  const team = teamOf(seat);
  const enemies = unitTargets(world, (unit) => teamOf(unit.owner) !== team);
  const heroes = world.heroes
    .filter((h) => teamOf(h.seat) !== team && alive(h) && h.cloak === 0)
    .map((at): Target => ({ of: "hero", at }));
  const target = choose(hero, aim, spell, [...enemies, ...heroes], chosen);
  if (target === undefined) return "refused";
  const impact = spotOf(target);
  if (target.of === "unit") {
    const unit = target.at;
    const hit = UNITS[unit.kind].robot ? damage : div(damage * power, 100);
    unit.hp -= div(hit * hideOf(world, unit, teamOf(unit.owner)), 100);
  } else if (target.of === "hero") {
    const victim = target.at;
    const foe = teamOf(victim.seat);
    const hit = div(damage * hideOf(world, victim, foe), 100);
    victim.quiet = 0;
    hurtBy(victim, seat);
    if (hit < victim.hp) victim.hp -= hit;
    else
      award(
        map,
        world,
        seat,
        foe,
        victim.x,
        victim.y,
        fell(world, victim, seat),
      );
  }
  return impact;
}

function stickyMine({
  map,
  world,
  hero,
  tx,
  ty,
  duration,
  aim,
}: CastEffect): Impact {
  const { seat } = hero;
  if (!openTile(map, tx, ty)) return "refused";
  const laid = world.mines.filter((mine) => mine.owner === seat);
  if (laid.length >= MINES_PER_HERO)
    world.mines.splice(world.mines.indexOf(laid[0]!), 1);
  world.mines.push({ owner: seat, ...aim, life: duration, stuck: -1 });
  return aim;
}

function repair({
  map,
  world,
  hero,
  aim,
  spell,
  chosen,
  power,
}: CastEffect): Impact {
  const team = teamOf(hero.seat);
  const friendly = unitTargets(world, (unit) => teamOf(unit.owner) === team);
  const target = choose(
    hero,
    aim,
    spell,
    mends(map, world, team, friendly),
    chosen,
  );
  if (target === undefined) return "refused";
  target.at.hp = least(target.at.hp + power, mostHp(map, target));
  return spotOf(target);
}

function fortify({ map, world, hero, spell, duration }: CastEffect): Impact {
  const team = teamOf(hero.seat);
  const sector = map.sectorOf[tileOf(hero.y) * map.width + tileOf(hero.x)]!;
  const flag = map.flags[sector];
  const owner = world.sectors[sector] ?? NEUTRAL;
  if (flag === undefined || owner < 0 || teamOf(owner) !== team)
    return "refused";
  const post = { x: centreOf(flag.x), y: centreOf(flag.y) };
  if (!within(post, hero, spell.radius)) return "refused";
  world.fortified[sector] = most(world.fortified[sector]!, duration);
  return post;
}

function flare({
  map,
  world,
  hero,
  tx,
  ty,
  duration,
  aim,
}: CastEffect): Impact {
  const { seat } = hero;
  if (!openTile(map, tx, ty)) return "refused";
  [hero.flare, hero.flareLeft] = [ty * map.width + tx, duration];
  for (const unit of world.units)
    if (unit.owner === seat && UNITS[unit.kind].robot && unit.lane < 0)
      unit.goal = FLARE;
  return aim;
}

const effects: Readonly<Record<SpellEffect, (cast: CastEffect) => Impact>> = {
  shockwave(cast) {
    shockwave(cast);
    return "origin";
  },
  rally({ world, hero, spell, duration }) {
    const team = teamOf(hero.seat);
    for (const unit of world.units)
      if (
        UNITS[unit.kind].robot &&
        teamOf(unit.owner) === team &&
        within(unit, hero, spell.radius)
      )
        unit.rally = most(unit.rally, duration);
    return "origin";
  },
  snipe,
  cloak({ hero, duration }) {
    hero.cloak = duration;
    return "origin";
  },
  stickyMine,
  hijack,
  repair,
  fortify,
  overclock({ hero, world, duration }) {
    const team = teamOf(hero.seat);
    world.overclock[team] = most(world.overclock[team]!, duration);
    return "origin";
  },
  dash({ map, hero, spell, tx, ty }) {
    dash(map, hero, spell.range, tx, ty);
    return "origin";
  },
  flare,
  blitz({ hero, duration }) {
    hero.blitz = duration;
    return "origin";
  },
  orbitalDrop: (cast) => dropUnit(cast, "lightTank"),
  turretDrop: (cast) => dropUnit(cast, "sentry"),
  ironHide: () => "refused",
  spotter: () => "refused",
};
/** Casts `hero`'s slot `slot` aimed at tile (`tx`, `ty`) if it can be cast; returns whether it was. */
export function cast(
  map: GameMap,
  world: World,
  hero: Hero,
  slot: number,
  tx = tileOf(hero.x),
  ty = tileOf(hero.y),
  chosen?: Chosen,
): boolean {
  const spell = kitOf(hero)[slot];
  const level = levelOf(hero.xp);
  if (spell === undefined || spell.passive || !alive(hero)) return false;
  if (level < spell.unlock || hero.spells[slot]! > 0) return false;
  if (hero.energy < spell.energy) return false;
  const aim = { x: centreOf(tx), y: centreOf(ty) };
  // A point spell aimed beyond its reach is refused, so it lands where the aiming circle said.
  if (
    spell.targeting === "point" &&
    !within(aim, hero, spell.range + AIM_SLACK)
  )
    return false;
  const origin = { x: hero.x, y: hero.y };
  const impact = effects[spell.effect]({
    map,
    world,
    hero,
    spell,
    tx,
    ty,
    aim,
    chosen,
    ...scaled(spell, level),
  });
  if (impact === "refused") return false;
  // DASH reports its original position as the target and its new position as the caster.
  const to = impact === "origin" ? origin : impact;
  // Units the spell killed die now, in id order, and earn the caster their XP.
  bury(map, world, hero.seat);
  hero.energy -= spell.energy;
  hero.spells[slot] = spellCooldown(hero, rankedCooldown(spell, level));
  world.events.push({
    type: "cast",
    seat: hero.seat,
    slot,
    effect: spell.effect,
    x: hero.x,
    y: hero.y,
    toX: to.x,
    toY: to.y,
  });
  return true;
}

const least = (a: number, b: number): number => (a < b ? a : b);

/** DASH: eight hops toward the aim, each well under a tile, so a wall stops it instead of being crossed. */
function dash(map: GameMap, hero: Hero, range: number, tx: number, ty: number) {
  let dx = centreOf(tx) - hero.x,
    dy = centreOf(ty) - hero.y;
  if (tx === tileOf(hero.x) && ty === tileOf(hero.y)) {
    const [fx, fy] = DIRS[hero.facing]!;
    [dx, dy] = [fx * range, fy * range];
  }
  const length = isqrt(dx * dx + dy * dy);
  if (length === 0) return;
  const reach = least(length, range);
  const [x0, y0] = [hero.x, hero.y];
  for (let hop = 1; hop <= 8; hop++) {
    const nx = x0 + div(dx * reach * hop, length * 8);
    const ny = y0 + div(dy * reach * hop, length * 8);
    [hero.x, hero.y] = settle(map, hero.x, hero.y, nx, ny);
    if (hero.x !== nx || hero.y !== ny) break;
  }
}

export * from "./spell-kit.js";
export { hideOf, unitMax, tickSpells, tickMines } from "./spell-status.js";

export type { Chosen } from "./spell-targets.js";
