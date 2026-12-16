import type { Figure } from "../pixel/kit.js";
import { BONE_KNIGHT, BONEWALKER } from "./bonewalker.js";
import { CAPTAIN } from "./captain.js";
import { CLAWBEAK_FIGURE } from "./clawbeak.js";
import { DRAKE_FIGURE } from "./drake.js";
import { IMP } from "./imp.js";
import { LANCER } from "./lancer.js";
import { OGRE } from "./ogre.js";
import { RAVAGER } from "./ravager.js";
import { VORHAL } from "./vorhal.js";
import { HEROES } from "./heroes.js";

export { HEROES, type HeroArt } from "./heroes.js";
/** Every figure the game draws, by name. The sprite sheet lab (`games/fuse-axe/lab/sprites.html`) shows them all. */
export const FIGURES: Readonly<Record<string, Figure>> = {
  brakka: HEROES.brakka.figure,
  rhea: HEROES.rhea.figure,
  gorm: HEROES.gorm.figure,
  ravager: RAVAGER,
  imp: IMP,
  ogre: OGRE,
  lancer: LANCER,
  captain: CAPTAIN,
  bonewalker: BONEWALKER,
  boneknight: BONE_KNIGHT,
  clawbeak: CLAWBEAK_FIGURE,
  drake: DRAKE_FIGURE,
  vorhal: VORHAL,
};
