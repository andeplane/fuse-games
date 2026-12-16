import type { EnemyKind, Tier } from "../engine/view.js";
import { BONE_KNIGHT, BONEWALKER, BONEWALKER_TIERS } from "./art/bonewalker.js";
import { CAPTAIN } from "./art/captain.js";
import { IMP } from "./art/imp.js";
import { LANCER, LANCER_TIERS } from "./art/lancer.js";
import { OGRE, OGRE_CROWNS, OGRE_RAGE, OGRE_TIERS } from "./art/ogre.js";
import { RAVAGER, RAVAGER_TIERS } from "./art/ravager.js";
import { VORHAL, VORHAL_RAGE } from "./art/vorhal.js";
import type { Figure } from "./pixel/kit.js";
import { type Palette } from "./pixel/palette.js";
import type { Point } from "./pixel/rig.js";

/**
 * What an enemy kind draws with: its figure, whose frames `enemyFrame` picks, and a palette per tier (none: the
 * figure's own).
 */
interface EnemyArt {
  readonly figure: Figure;
  readonly tiers: Readonly<Record<Tier, Palette | undefined>>;
  /** A tier with a figure of its own, playing the same frames (a bonewalker's violet knight, in armour). */
  readonly figures?: Readonly<Partial<Record<Tier, Figure>>>;
  /** Enraged (an ogre whose twin has fallen, Vorhal's second phase): a palette per tier, and where it steams. */
  readonly rage?: {
    readonly tiers: Readonly<Record<Tier, Palette>>;
    readonly crowns?: Readonly<Record<string, Point>>;
  };
  /** Its shadow's width as a multiple of a body's (none: a body's). */
  readonly shade?: number;
}
/** Every enemy kind's art. A kind from a build with more of them draws as a ravager, as `enemyFrame` plays it. */
export const ENEMY_ART: Readonly<Record<EnemyKind, EnemyArt>> = {
  ravager: {
    figure: RAVAGER,
    tiers: { 0: undefined, 1: RAVAGER_TIERS.rust, 2: RAVAGER_TIERS.violet },
  },
  imp: { figure: IMP, tiers: { 0: undefined, 1: undefined, 2: undefined } },
  ogre: {
    figure: OGRE,
    tiers: OGRE_TIERS,
    rage: { tiers: OGRE_RAGE, crowns: OGRE_CROWNS },
    shade: 1.5,
  },
  lancer: { figure: LANCER, tiers: LANCER_TIERS },
  // The lancer captain in his own black steel and gold whatever his palette, thrusting from his drake's saddle
  // (`captain.ts`).
  captain: {
    figure: CAPTAIN,
    tiers: { 0: undefined, 1: undefined, 2: undefined },
  },
  // A bonewalker in its grave cloth or rust rags; the violet knight in armour and a violet cape.
  bonewalker: {
    figure: BONEWALKER,
    tiers: {
      0: BONEWALKER_TIERS.grave,
      1: BONEWALKER_TIERS.rust,
      2: BONEWALKER_TIERS.violet,
    },
    figures: { 2: BONE_KNIGHT },
  },
  // Vorhal in his own black-violet plate whatever his palette, burning red in his second phase (`vorhal.ts`).
  vorhal: {
    figure: VORHAL,
    tiers: { 0: undefined, 1: undefined, 2: undefined },
    rage: { tiers: { 0: VORHAL_RAGE, 1: VORHAL_RAGE, 2: VORHAL_RAGE } },
    shade: 1.5,
  },
};
