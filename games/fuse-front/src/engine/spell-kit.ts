import { div } from "./math.js";
import {
  BLITZ_SPEED,
  MAX_LEVEL,
  RANK_TWO,
  STEPS_PER_SECOND,
  TILE,
  ULTIMATE_LEVEL,
  type HeroKind,
} from "./tuning.js";
import type { Hero } from "./world.js";

export const SPELL_EFFECTS = [
  "shockwave",
  "rally",
  "ironHide",
  "orbitalDrop",
  "snipe",
  "cloak",
  "stickyMine",
  "hijack",
  "repair",
  "turretDrop",
  "fortify",
  "overclock",
  "dash",
  "flare",
  "spotter",
  "blitz",
] as const;
export type SpellEffect = (typeof SPELL_EFFECTS)[number];

/** Each effect's one line for the HUD's tooltips. */
const DESCRIPTIONS: Readonly<Record<SpellEffect, string>> = {
  shockwave: "Damages, stuns and knocks back enemy units around Brick.",
  rally: "Nearby robots reload and walk faster for a while.",
  ironHide: "Passive: Brick and nearby vehicles take less damage.",
  orbitalDrop: "Drops a heavily armoured light tank beside Brick.",
  snipe: "A long shot at one enemy unit or hero; tanks take less.",
  cloak: "Vix cannot be targeted, and takes flags without an alert.",
  stickyMine: "Lays a mine that sticks to the next enemy tank and blows.",
  hijack: "An enemy light tank switches to your side.",
  repair: "Heals a friendly unit, hero or building, even a ruined turret.",
  turretDrop: "Places a sentry gun beside Rivet that burns out over time.",
  fortify: "The flag Rivet stands by cannot change hands for a while.",
  overclock: "Your team's factories build twice as fast for a while.",
  dash: "Tally dashes toward the aimed spot, stopping at walls.",
  flare: "Marks a spot your pushing robots make for.",
  spotter: "Passive: enemies near Tally take more damage.",
  blitz: "Your robots in Tally's sector walk faster for a while.",
};

export interface Spell {
  name: string;
  effect: SpellEffect;
  /** One line on what it does, for tooltips. */
  desc: string;
  /** What the aim tile means (see above). */
  targeting: "self" | "point" | "unit";
  /** A passive is always on from its unlock level and cannot be cast. */
  passive: boolean;
  unlock: number;
  /** Steps. */
  cooldown: number;
  energy: number;
  /** Sub-pixels: how far from the hero it may aim (0 for `self`), and its area. */
  range: number;
  radius: number;
  /** Steps a status lasts. */
  duration: number;
  durationPerLevel: number;
  /** Percent, for a knockback sub-pixels (at most a tile, so nothing is pushed through a wall), or hit points healed. */
  power: number;
  powerPerLevel: number;
  /** Hit points it takes from each enemy unit it reaches. */
  damage: number;
  damagePerLevel: number;
}

const s = (seconds: number): number => seconds * STEPS_PER_SECOND;
/** How much faster a rallied robot reloads, in percent (it walks `RALLY_SPEED` percent faster, `move.ts`). */
export const RALLY_PERCENT = 50;
/** An Orbital Drop tank's hit points: it lands far tougher than a factory's. */
export const DROP_HP = 650;
/** Steps a STICKY MINE rides its tank before it goes off, and the mines a seat keeps at once. */
export const MINE_FUSE = s(1);
export const MINES_PER_HERO = 3;
/** The sentries a seat keeps at once, and the production clock under OVERCLOCK in percent (`productionRate`). */
export const SENTRIES_PER_HERO = 2;
export const OVERCLOCK_PERCENT = 200;
const spell = (
  fields: Partial<Spell> & Pick<Spell, "name" | "effect">,
): Spell => ({
  desc: DESCRIPTIONS[fields.effect],
  targeting: "self",
  passive: false,
  unlock: 1,
  cooldown: 0,
  energy: 0,
  range: 0,
  radius: 0,
  duration: 0,
  durationPerLevel: 0,
  power: 0,
  powerPerLevel: 0,
  damage: 0,
  damagePerLevel: 0,
  ...fields,
});

export const KITS: Readonly<Record<HeroKind, readonly Readonly<Spell>[]>> = {
  brick: [
    spell({
      name: "Shockwave",
      effect: "shockwave",
      cooldown: s(10),
      energy: 40,
      radius: 3 * TILE,
      duration: s(2),
      durationPerLevel: 2,
      power: TILE,
      damage: 70,
      damagePerLevel: 12,
    }),
    spell({
      name: "Rally Cry",
      effect: "rally",
      cooldown: s(20),
      energy: 60,
      radius: 8 * TILE,
      duration: s(6),
      durationPerLevel: s(0.5),
      power: RALLY_PERCENT,
    }),
    spell({
      name: "Iron Hide",
      effect: "ironHide",
      passive: true,
      radius: 6 * TILE,
      power: 15,
      powerPerLevel: 1,
    }),
    spell({
      name: "Orbital Drop",
      effect: "orbitalDrop",
      unlock: ULTIMATE_LEVEL,
      cooldown: s(90),
      energy: 100,
    }),
  ],
  // prettier-ignore
  vix: [
    spell({ name: "Snipe", effect: "snipe", targeting: "unit", cooldown: s(10), energy: 35, range: 10 * TILE,
      radius: 3 * TILE, power: 300, damage: 100, damagePerLevel: 14 }),
    spell({ name: "Cloak", effect: "cloak", cooldown: s(18), energy: 40, duration: s(5) }),
    spell({ name: "Sticky Mine", effect: "stickyMine", targeting: "point", cooldown: s(6), energy: 30,
      range: 3 * TILE, radius: TILE, duration: s(60), damage: 220, damagePerLevel: 30 }),
    spell({ name: "Hijack", effect: "hijack", targeting: "unit", unlock: ULTIMATE_LEVEL, energy: 100, cooldown: s(60),
      range: 6 * TILE, radius: 3 * TILE }),
  ],
  // prettier-ignore
  rivet: [
    spell({ name: "Repair Beam", effect: "repair", targeting: "unit", cooldown: s(6), energy: 30, range: 6 * TILE,
      radius: 4 * TILE, power: 160, powerPerLevel: 25 }),
    spell({ name: "Turret Drop", effect: "turretDrop", cooldown: s(20), energy: 50 }),
    spell({ name: "Fortify Flag", effect: "fortify", cooldown: s(25), energy: 40, radius: 3 * TILE, duration: s(10),
      durationPerLevel: s(1) }),
    spell({ name: "Overclock", effect: "overclock", unlock: ULTIMATE_LEVEL, energy: 100, cooldown: s(75), duration: s(15),
      power: OVERCLOCK_PERCENT }),
  ],
  // prettier-ignore
  tally: [
    spell({ name: "Dash", effect: "dash", targeting: "point", cooldown: s(6), energy: 25, range: 4 * TILE }),
    spell({ name: "Flare", effect: "flare", targeting: "point", cooldown: s(15), energy: 35, range: 10 * TILE,
      duration: s(10) }),
    spell({ name: "Spotter", effect: "spotter", passive: true, radius: 5 * TILE, power: 10, powerPerLevel: 1 }),
    spell({ name: "Blitz", effect: "blitz", unlock: ULTIMATE_LEVEL, energy: 100, cooldown: s(60), duration: s(10),
      power: BLITZ_SPEED }),
  ],
};

// Frozen, so a view can share the rows (`SPELL_INFO`).
for (const kit of Object.values(KITS))
  for (const row of kit) Object.freeze(row);

/** A hero's spells by slot. */
export const kitOf = (hero: Hero): readonly Readonly<Spell>[] =>
  KITS[hero.kind];
/** Whether `kind`'s kit has a spell with `effect`. */
export const kitHas = (kind: HeroKind, effect: SpellEffect): boolean =>
  KITS[kind].some((each) => each.effect === effect);

export const scaled = (spell: Spell, level: number) => ({
  duration: spell.duration + spell.durationPerLevel * (level - 1),
  power: spell.power + spell.powerPerLevel * (level - 1),
  damage: spell.damage + spell.damagePerLevel * (level - 1),
});

/**
 * A spell's rank at `level` (`RANK_TWO`): 2 from `RANK_TWO.basic` for a basic spell and from `RANK_TWO.ultimate` for
 * an ultimate (one that unlocks at `ULTIMATE_LEVEL`), else 1.
 */
export const rankOf = (spell: Spell, level: number): number =>
  level >= (spell.unlock >= ULTIMATE_LEVEL ? RANK_TWO.ultimate : RANK_TWO.basic)
    ? 2
    : 1;
/** A spell's cooldown at `level`: rank 2 casts with `RANK_TWO.cooldown` percent of it (items then cut it, `shop.ts`). */
export const rankedCooldown = (spell: Spell, level: number): number =>
  rankOf(spell, level) > 1
    ? div(spell.cooldown * RANK_TWO.cooldown, 100)
    : spell.cooldown;

/** The longest a status of `effect` can last, for checkpoint validation. */
export function longest(effect: SpellEffect): number {
  let most = 0;
  for (const kit of Object.values(KITS))
    for (const each of kit)
      if (each.effect === effect && scaled(each, MAX_LEVEL).duration > most)
        most = scaled(each, MAX_LEVEL).duration;
  return most;
}
