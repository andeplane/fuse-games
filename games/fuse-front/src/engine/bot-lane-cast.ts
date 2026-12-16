import { alive, heroMaxHp } from "./hero.js";
import type { GameMap } from "./map.js";
import { div } from "./math.js";
import { centreOf } from "./move.js";
import { kitOf } from "./spells.js";
import type { Command } from "./step.js";
import { HEROES, teamOf } from "./tuning.js";
import { fortSite, type Hero, type World } from "./world.js";
import type { Profile } from "./bot.js";
import {
  type Spot,
  near,
  tileOfSpot,
  lowest,
  dashToward,
  type Plan,
  appendCast,
  nearbyForces,
} from "./bot-aim.js";

interface Caster {
  map: GameMap;
  world: World;
  hero: Hero;
  profile: Profile;
  rivals: Hero[];
}

/** What a think is doing: taking a fight, fleeing one, bringing down a structure, or none of these. */
export type Mode = "fight" | "flee" | "siege" | "calm";

const pick = (at: Spot | undefined, of: number, id: number) =>
  at ? ([tileOfSpot(at), { of, id }] as const) : ([null] as const);

function woundedAlly(world: World, hero: Hero) {
  const team = teamOf(hero.seat);
  const reach = kitOf(hero)[0]!.range;
  const ratio = (h: Hero) => div(h.hp * 1000, heroMaxHp(h));
  return world.heroes
    .filter(
      (h) =>
        alive(h) &&
        teamOf(h.seat) === team &&
        ratio(h) < 700 &&
        near(hero, h, reach),
    )
    .sort((a, b) => ratio(a) - ratio(b) || a.seat - b.seat)[0];
}

function snipeTarget(world: World, hero: Hero) {
  const team = teamOf(hero.seat);
  const reach = kitOf(hero)[0]!.range;
  return lowest(
    world.heroes.filter(
      (h) =>
        alive(h) &&
        teamOf(h.seat) !== team &&
        h.cloak === 0 &&
        near(hero, h, reach),
    ),
  );
}

/** At most one spell a think, pushed onto `out`, when `mode` and the kit call for it; easy casts only its first slot. */
export function laneCast(caster: Caster, out: Command[], mode: Mode): void {
  const { world, hero, profile, rivals } = caster;
  if (out.some((command) => command.type === "cast")) return;

  const forces = nearbyForces(world, hero, "lane");
  const { crowd, robots, room } = forces;
  const busy = mode === "fight" || mode === "siege";
  const flee = mode === "flee" && rivals.length > 0;
  const own = tileOfSpot(hero);
  const hurt = woundedAlly(world, hero);

  const plans: Plan[] =
    hero.kind === "vix"
      ? vixPlans(caster, mode, flee, forces)
      : hero.kind === "rivet"
        ? [
            [0, hurt !== undefined, ...pick(hurt, 1, hurt?.seat ?? 0)],
            [1, busy && room, own],
          ]
        : hero.kind === "tally"
          ? tallyPlans(caster, mode, busy && robots >= profile.rally, flee)
          : [
              [0, profile.shockwave > 0 && crowd >= profile.shockwave, own],
              [1, profile.rally > 0 && robots >= profile.rally && busy, own],
              [3, profile.drop && room && busy, own],
            ];
  appendCast(hero, profile, plans, out);
}

function vixPlans(
  { world, hero }: Caster,
  mode: Mode,
  flee: boolean,
  { room, tank }: ReturnType<typeof nearbyForces>,
): Plan[] {
  const kit = kitOf(hero);
  const own = tileOfSpot(hero);
  const inReach = (slot: number, at: Spot) => near(hero, at, kit[slot]!.range);
  const snipe = snipeTarget(world, hero);

  return [
    [
      3,
      room && tank !== undefined && inReach(3, tank),
      ...pick(tank, 0, tank?.id ?? 0),
    ],
    [
      0,
      snipe !== undefined && mode !== "flee",
      ...pick(snipe, 1, snipe?.seat ?? 0),
    ],
    [1, flee, own],
    [2, tank !== undefined, own],
  ];
}

function tallyPlans(
  { map, hero, rivals }: Caster,
  mode: Mode,
  blitz: boolean,
  flee: boolean,
): Plan[] {
  const { seat } = hero,
    own = tileOfSpot(hero);
  const prey = lowest(rivals);
  const fort = fortSite(map, seat);
  const home = { x: centreOf(fort.x), y: centreOf(fort.y) };
  return [
    [3, blitz, own],
    [0, flee, dashToward(hero, home)],
    [
      0,
      mode === "fight" && !!prey && !near(hero, prey, HEROES.tally.range),
      prey ? dashToward(hero, prey) : null,
    ],
  ];
}
