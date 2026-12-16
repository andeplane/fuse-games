import {
  BACK_ATTACK,
  COMBO,
  DASH,
  JUMP_ATTACK,
  HERO_KINDS,
  SPELLS,
  type HeroKind,
  type SpellKind,
  type Swing,
} from "./tuning.js";
import { GRAVITY, JUMP_VZ } from "./coordinates.js";

export interface SwingSteps {
  readonly startup: number;
  readonly active: number;
  readonly recovery: number;
}
/** A hero's three swings, `attack1` to `attack3`. */
export type Swings = readonly [SwingSteps, SwingSteps, SwingSteps];
const timing = ({ startup, active, recovery }: Swing): SwingSteps => ({
  startup,
  active,
  recovery,
});
const steps = (kind: HeroKind): Swings => {
  const [first, second, third] = COMBO[kind];
  return [timing(first), timing(second), timing(third)];
};
/** Each hero's three swings (`attack1`–`attack3`) as steps of wind-up, blade out and recovery, to time the frames. */
export const SWING_STEPS: Readonly<Record<HeroKind, Swings>> = {
  brakka: steps("brakka"),
  rhea: steps("rhea"),
  gorm: steps("gorm"),
};

/** Each hero's back attack as steps of wind-up, blade out and recovery. */
export const BACK_STEPS: Readonly<Record<HeroKind, SwingSteps>> = {
  brakka: timing(BACK_ATTACK.brakka),
  rhea: timing(BACK_ATTACK.rhea),
  gorm: timing(BACK_ATTACK.gorm),
};
/** A dash's steps: its blow is out on every `animStep` below `active`, then it stands for `recovery`. */
export interface DashSteps {
  readonly active: number;
  readonly recovery: number;
}
const dashSteps = (kind: HeroKind): DashSteps => ({
  active: DASH[kind].active,
  recovery: DASH[kind].recovery,
});
/** Each hero's dash attack as steps of its blow out and its recovery. */
export const DASH_STEPS: Readonly<Record<HeroKind, DashSteps>> = {
  brakka: dashSteps("brakka"),
  rhea: dashSteps("rhea"),
  gorm: dashSteps("gorm"),
};
/** The steps each hero's jump attack winds up: its blade is out from this `animStep` until the hero lands. */
export const STAB_STEPS: Readonly<Record<HeroKind, number>> = {
  brakka: JUMP_ATTACK.brakka.startup,
  rhea: JUMP_ATTACK.rhea.startup,
  gorm: JUMP_ATTACK.gorm.startup,
};

/**
 * The steps a jump rises: it climbs on every `animStep` below this and falls from this one on. Step `n` of a jump
 * moves it by the launch speed less `n` pulls of gravity, so it climbs while that is above zero.
 */
export const JUMP_RISE_STEPS = Math.ceil(JUMP_VZ / GRAVITY);

/** A spell level's steps (from 1): enemies stand frozen until `hit`, when its blow lands, and it is gone at `steps`. */
export interface SpellSteps {
  readonly steps: number;
  readonly hit: number;
}
const spellSteps = (kind: HeroKind): readonly SpellSteps[] =>
  SPELLS[kind].levels.map(({ steps, hit }) => ({ steps, hit }));
/**
 * Each spell's timing by level, `SPELL_STEPS[kind][level - 1]`, against a `SpellView`'s `age`. Keyed by the spell the
 * way `SPELLS` says which hero casts it, so a change there cannot leave this table on the wrong hero.
 */
export const SPELL_STEPS = Object.fromEntries(
  HERO_KINDS.map((kind) => [SPELLS[kind].kind, spellSteps(kind)]),
) as Readonly<Record<SpellKind, readonly SpellSteps[]>>;
