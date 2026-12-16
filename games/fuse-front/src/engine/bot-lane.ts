/**
 * MOBA bots on a lane map (v3 M5), as ordinary commands: what a lane bot's living hero does on a think, at most one
 * cast and one walk or attack. Pure, like `bot.ts`, which calls it: it reads what a player sees, never the RNG or
 * anything it remembers, so its hysteresis lives in the hero's own state (a walk home is a `move` to its fort's tile,
 * kept until it arrives; a fight or a chase is its focus). The first that applies:
 *
 * 1. **Rest** at the fountain to `Profile.rested`; **shop** there (`bot-shop.ts`), walking home when hurt or in a lull
 *    with the gold for its next item, or with 1.5 times it. Hurt below `Profile.retreat` (or out of energy and hurt)
 *    it falls back behind its outermost tower and rests there: a calm hero heals fast (`HERO.regen`).
 * 2. **Fight** the weakest enemy hero within 10 tiles when its side's strength (hit points times damage on heroes, with
 *    `Profile.sense` the towers that reach the fight and the longer gun's free shots) wins by `Profile.nerve`; a fight
 *    it is in holds until it sways `SWAY` below, and lets go of a hero walking away out of reach. Otherwise it steps
 *    out of an enemy hero's reach.
 * 3. **Towers:** out of an enemy structure's reach unless its wave tanks it (`TANKS`), two heroes stand there with
 *    no enemy hero near, or it outlasts the structure alone (a dive that wins); out at once when one aims at it.
 * 4. **Help** a teammate fighting a hero within `Profile.aware` tiles on its own half of the map.
 * 5. **Last hit** the weakest enemy unit its next shot kills, by `Profile.lastHit` percent of the shot's exact damage.
 * 6. **Siege** a structure it may stand by (3). 7. **Group** on the enemy structure nearest the team while it has
 *    more heroes standing (a lone hero only on one it outlasts).
 * 8. **Jungle:** a jungle flag within `Profile.jungle` tiles of walk, from level 3 and healthy, while no enemy stands
 *    near and its lane is pushed past half way (a roamer goes twice as far, whatever its lane).
 * 9. **Lane:** stand at its wave's front, while an enemy hero contests the lane no closer to the enemy wave than its
 *    gun's reach (so it farms that wave rather than pushes it), 2 tiles ahead when none does or its team leads in
 *    razed structures; in a lull it holds its ground rather than walk back to meet its next wave.
 *
 * Lanes (`botLane`): 1v1 mid, 3v3 a lane each, 2v2 top and bottom, or with `Profile.roam` mid and a roamer. Spells
 * per kit (`laneCast`) never fire into nothing: no ORBITAL DROP or BLITZ outside a fight or siege, and no OVERCLOCK or
 * FLARE, since lane factories build nothing and waves ignore flares.
 */
import { openTile } from "./flow.js";
import { alive, heroGun, heroMaxHp } from "./hero.js";
import type { GameMap } from "./map.js";
import { div } from "./math.js";
import { centreOf, tileOf } from "./move.js";
import type { Command } from "./step.js";
import { razedBy, seatLane } from "./waves.js";
import { HEROES, TILE, teamOf } from "./tuning.js";
import { NEUTRAL, fortSite, type Hero, type World } from "./world.js";
import type { Profile } from "./bot.js";
import { NEAR, near, tileOfSpot } from "./bot-aim.js";
import { SCOUT, STAND, rest, pushLane } from "./bot-lane-goal.js";
import {
  fight,
  towerCover,
  helpAlly,
  lastHit,
  siege,
  group,
} from "./bot-lane-fight.js";
import { laneCast, type Mode } from "./bot-lane-cast.js";
import { trackOf, progress, tileAt } from "./bot-track.js";

/** Enemy heroes within this weigh in a fight: past a hero's 5-tile gun and the wave between, so two standing
 * off at their waves' fronts still meet. */
const FIGHT = 10 * TILE;

/** The lane a bot plays, or -1 for a roamer (`Profile.roam` on a two-seat team). */
export function botLane(
  map: GameMap,
  world: World,
  seat: number,
  profile: Profile,
) {
  const team = world.players.filter((p) => p.team === teamOf(seat));
  const mid = map.lanes.findIndex((lane) => lane.name === "mid");
  if (mid >= 0 && team.length === 1) return mid;
  if (mid >= 0 && team.length === 2 && profile.roam)
    return team[0]!.seat === seat ? mid : -1;
  return seatLane(map, world, seat);
}

/**
 * A lane bot's commands for this think. A hero focus no rule kept this think is dropped with a stop (a `move` to
 * its own tile), so a fight it let go of doesn't run on as a chase.
 */
export function laneCommands(
  map: GameMap,
  world: World,
  hero: Hero,
  profile: Profile,
): Command[] {
  const kept = { hero: false };
  const turn = laneTurn(map, world, hero, profile, kept);
  const out = decide(turn);
  const [x, y] = tileOfSpot(hero);
  const moves = out.some((c) => c.type !== "cast");
  if (hero.focusOf === 1 && !kept.hero && !moves && openTile(map, x, y))
    out.push({ seat: hero.seat, type: "move", x, y });
  return out;
}

/** Shared observations and command builders, scoped to one hero on this tick. */
function laneTurn(
  map: GameMap,
  world: World,
  hero: Hero,
  profile: Profile,
  kept: { hero: boolean },
) {
  const { seat } = hero;
  const team = teamOf(seat);
  const fort = fortSite(map, seat);
  const max = heroMaxHp(hero);
  const range = HEROES[hero.kind].range;
  const gun = heroGun(hero);
  const out: Command[] = [];
  // A walk within a tile of the one it is on keeps it, so a goal that drifts doesn't rebuild a flow field each think.
  const [gx, gy] = [hero.goal % map.width, div(hero.goal, map.width)];
  const walk = (x: number, y: number, sweep = false): Command[] => {
    const goal = y * map.width + x;
    if (
      goal === tileOf(hero.y) * map.width + tileOf(hero.x) ||
      !openTile(map, x, y)
    )
      return out;
    const same =
      hero.goal >= 0 &&
      x - gx <= 1 &&
      gx - x <= 1 &&
      y - gy <= 1 &&
      gy - y <= 1;
    if (same && hero.sweep > 0 === sweep && hero.focusOf < 0) return out;
    out.push({ seat, type: sweep ? "attackMove" : "move", x, y });
    return out;
  };
  const attack = (of: number, id: number): Command[] => {
    kept.hero ||= of === 1;
    if (hero.focusOf !== of || hero.focus !== id)
      out.push({ seat, type: "attack", of, id });
    return out;
  };
  const foes = world.heroes.filter((h) => alive(h) && teamOf(h.seat) !== team);
  const allies = world.heroes.filter(
    (h) => alive(h) && teamOf(h.seat) === team,
  );
  // Enemy heroes near enough to stop a rest or a trip home, and the wider set that weighs in a fight.
  const close = foes.filter((h) => h.cloak === 0 && near(hero, h, NEAR));
  const rivals = foes.filter((h) => h.cloak === 0 && near(hero, h, FIGHT));
  const caster = { map, world, hero, profile, rivals };
  const spell = (mode: Mode) => laneCast(caster, out, mode);
  const lane = botLane(map, world, seat, profile);
  const laneOf = lane >= 0 ? lane : seatLane(map, world, seat);
  const track = trackOf(map.lanes[laneOf]!, team);
  const mine = progress(track, hero.x, hero.y);
  const back = () => walk(...tileAt(track, mine - 6 * TILE - (mine % STAND)));
  // How far along its lane its outermost standing structure stands: behind it is safe.
  let own = 0;
  for (const building of world.buildings) {
    const site = map.sites[building.id]!;
    if (site.lane !== laneOf || site.team !== team || building.hp <= 0)
      continue;
    const at = progress(track, centreOf(site.x), centreOf(site.y));
    own = at > own ? at : own;
  }

  const razed = razedBy(map, world.buildings);
  const lead = razed[team]! - razed[1 - team]!;
  const lull = !world.units.some(
    (u) =>
      u.owner !== NEUTRAL && teamOf(u.owner) !== team && near(hero, u, SCOUT),
  );
  return {
    map,
    world,
    hero,
    profile,
    seat,
    team,
    fort,
    max,
    range,
    gun,
    out,
    walk,
    attack,
    foes,
    allies,
    close,
    rivals,
    spell,
    lane,
    laneOf,
    track,
    mine,
    back,
    own,
    lead,
    lull,
  };
}

export type LaneTurn = ReturnType<typeof laneTurn>;

/** Returning an empty command list means hold position. Only undefined passes the turn to the next rule. */
function decide(turn: LaneTurn): Command[] {
  const restOrDuel = rest(turn) ?? fight(turn);
  if (restOrDuel) return restOrDuel;
  const cover = towerCover(turn);
  if (cover.retreat) {
    turn.spell("flee");
    return turn.back();
  }
  const actions =
    helpAlly(turn, cover.holds) ?? lastHit(turn) ?? siege(turn, cover.holds);
  if (actions) return actions;
  turn.spell("calm");
  return group(turn, cover.outlasts) ?? pushLane(turn, cover.holds);
}
