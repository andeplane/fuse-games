import { UNREACHABLE, flowField, openTile } from "./flow.js";
import { atFountain } from "./gold.js";
import { alive, heroMaxEnergy, heroMaxHp, levelOf } from "./hero.js";
import { ITEMS } from "./items.js";
import type { GameMap } from "./map.js";
import { div } from "./math.js";
import { centreOf, tileOf } from "./move.js";
import { nextBuy } from "./bot-shop.js";
import type { Command } from "./step.js";
import { STRAIGHT, TILE, TOWER, teamOf } from "./tuning.js";
import { NEUTRAL, type Hero, type World } from "./world.js";
import { type Spot, near, tileOfSpot } from "./bot-aim.js";
import { progress, tileAt } from "./bot-track.js";
import type { LaneTurn } from "./bot-lane.js";
import { guns } from "./bot-lane-fight.js";

export const SCOUT = 16 * TILE;
/** Lane stands snap to this spacing, so a hero's walks reuse the flow fields they build. */
export const STAND = 2 * TILE;

/** Rest and retreat are resolved before the bot considers attacking. */
export function rest(turn: LaneTurn) {
  const { map, hero, profile, seat, fort, max, out, walk, close, spell, lull } =
    turn;
  const energy = heroMaxEnergy(hero);
  if (atFountain(map, hero)) {
    const rested =
      hero.hp * 100 >= max * profile.rested && hero.energy * 100 >= energy * 60;
    // A walk out is cancelled with a stop on the fort's tile, where `walk` sends nothing.
    if (!rested && close.length === 0) {
      if (hero.goal >= 0 && hero.goal !== fort.y * map.width + fort.x)
        out.push({ seat, type: "move", x: fort.x, y: fort.y });
      return out;
    }
  } else {
    const id = nextBuy(hero);
    const hurt = hero.hp * 10 < max * 7;
    const shopping =
      id >= 0 &&
      hero.items.includes(-1) &&
      hero.gold * 2 >= ITEMS[id]!.cost * (hurt || lull ? 2 : 3);
    if (
      hero.goal === fort.y * map.width + fort.x ||
      (shopping && close.length === 0)
    ) {
      spell("flee");
      return walk(fort.x, fort.y);
    }

    return fallBack(turn, energy);
  }
}

function fallBack(turn: LaneTurn, energy: number) {
  const {
    mine,
    own,
    hero,
    max,
    profile,
    track,
    spell,
    walk,
    close,
    map,
    out,
    seat,
  } = turn;
  const tired = hero.energy * 100 < energy * 20 && hero.hp * 2 < max;
  const low = hero.hp * 100 < max * profile.retreat || tired;
  // Behind its tower with an enemy hero come after it, it fights there (its tower on its side) rather than rest.
  const behind = mine <= own - TILE;
  if (low && !behind) {
    spell("flee");
    return walk(...tileAt(track, own - 3 * TILE));
  }
  if (
    behind &&
    close.length === 0 &&
    (low || hero.hp * 100 < max * profile.rested)
  ) {
    // It rests where it stands: a walk under way stops.
    const [x, y] = tileOfSpot(hero);
    if (hero.goal >= 0 && openTile(map, x, y))
      out.push({ seat, type: "move", x, y });
    return out;
  }
}

function waveFronts({ world, team, laneOf, track }: LaneTurn) {
  // Its wave's front and the enemy wave's on its lane, as lengths along it from its own end.
  let front = -1,
    enemyFront = -1;
  for (const unit of world.units) {
    if (unit.lane !== laneOf) continue;
    const at = progress(track, unit.x, unit.y);
    if (teamOf(unit.owner) === team) front = at > front ? at : front;
    else if (enemyFront < 0 || at < enemyFront) enemyFront = at;
  }
  return { front, enemyFront };
}

function safeStand(
  turn: LaneTurn,
  holds: (index: number) => boolean,
  stand: number,
) {
  const { map, world, team, laneOf, track } = turn;
  // Never into a structure's reach it may not stand in.
  const [sx, sy] = tileAt(track, stand);
  for (const index of guns(
    turn,
    team,
    { x: centreOf(sx), y: centreOf(sy) },
    TILE,
  ))
    if (!holds(index)) {
      const site = map.sites[world.buildings[index]!.id]!;
      if (site.lane >= 0 && site.lane !== laneOf) continue;
      const at =
        progress(track, centreOf(site.x), centreOf(site.y)) -
        TOWER.range -
        2 * TILE;
      stand = at < stand ? at : stand;
    }
  return stand;
}

function jungleGoal(turn: LaneTurn, front: number, enemyFront: number) {
  const { map, world, hero, profile, walk, lane, track } = turn;
  // 8. The jungle.
  const half = div(track.at.at(-1)!, 2);
  const pushed = front > half && (enemyFront < 0 || enemyFront > half);
  if (lane < 0 || pushed) {
    const flag = jungleFlag(
      map,
      world,
      hero,
      profile.jungle * (lane < 0 ? 2 : 1),
      lane < 0,
    );
    if (flag >= 0) return walk(flag % map.width, div(flag, map.width), true);
  }
}

export function pushLane(
  turn: LaneTurn,
  holds: (index: number) => boolean,
): Command[] {
  const { hero, range, out, walk, foes, track, mine, own, lead, lull } = turn;
  const { front, enemyFront } = waveFronts(turn);
  const jungle = jungleGoal(turn, front, enemyFront);
  if (jungle) return jungle;

  // 9. The lane.
  const watch = tileAt(track, front < 0 ? mine : front);
  const contested =
    lead <= 0 &&
    foes.some(
      (h) =>
        h.cloak === 0 &&
        near(h, { x: centreOf(watch[0]), y: centreOf(watch[1]) }, SCOUT),
    );
  let stand = front < 0 ? own - 2 * TILE : front + (contested ? 0 : 2 * TILE);
  const edge = enemyFront - range + TILE;
  if (contested && enemyFront >= 0 && stand > edge) stand = edge;
  if (lull && stand < mine) stand = mine;
  stand = safeStand(turn, holds, stand);
  const [x, y] = tileAt(track, stand < 0 ? 0 : stand - (stand % STAND));
  if (near(hero, { x: centreOf(x), y: centreOf(y) }, 2 * TILE)) return out;
  return walk(x, y, !contested);
}

/**
 * The tile of the jungle flag its team doesn't hold (nor FORTIFY) cheapest to walk to within `reach` tiles, from level
 * 3 with 80 percent hit points, while no enemy unit (camp guards aside) stands within `SCOUT` and no enemy hero within
 * twice that (a laner, so no enemy hero pushes its lane while it is gone) or `SCOUT` (a roamer); -1 otherwise.
 */
function jungleFlag(
  map: GameMap,
  world: World,
  hero: Hero,
  reach: number,
  roamer: boolean,
) {
  const team = teamOf(hero.seat);
  if (reach <= 0 || levelOf(hero.xp) < 3 || hero.hp * 10 < heroMaxHp(hero) * 8)
    return -1;
  const enemy = (owner: number, at: Spot, r: number) =>
    owner !== NEUTRAL && teamOf(owner) !== team && near(hero, at, r);
  if (world.units.some((u) => enemy(u.owner, u, SCOUT))) return -1;
  if (
    world.heroes.some(
      (h) =>
        alive(h) &&
        h.cloak === 0 &&
        enemy(h.seat, h, roamer ? SCOUT : 2 * SCOUT),
    )
  )
    return -1;
  const at = tileOf(hero.y) * map.width + tileOf(hero.x);
  let best = -1,
    bestCost = reach * STRAIGHT + 1;
  for (const [sector, flag] of map.flags.entries()) {
    const owner = world.sectors[sector]!;
    if (map.sectorKinds[sector] !== "jungle" || world.fortified[sector]! > 0)
      continue;
    if (owner !== NEUTRAL && teamOf(owner) === team) continue;
    const tile = flag.y * map.width + flag.x;
    const cost = flowField(map, tile).cost(at);
    if (cost !== UNREACHABLE && cost < bestCost)
      [best, bestCost] = [tile, cost];
  }
  return best;
}
