import type { HeroKind } from "../../engine/view.js";
import type { Figure, Pose } from "../pixel/kit.js";
import type { Sprite } from "../pixel/sprite.js";
import type { HeroFrame } from "./animate.js";
import { BRAKKA, BRAKKA_PORTRAIT, BRAKKA_POSES } from "./brakka.js";
import { GORM, GORM_PORTRAIT, GORM_POSES } from "./gorm.js";
import { RHEA, RHEA_PORTRAIT, RHEA_POSES } from "./rhea.js";

/** A hero's figure, which paints every `HERO_FRAMES` frame, the poses it paints them from, and its HUD portrait. */
export interface HeroArt {
  readonly figure: Figure<HeroFrame>;
  readonly poses: Readonly<Record<HeroFrame, Pose>>;
  readonly portrait: Sprite;
}
/** Every hero's art by kind. */
export const HEROES: Readonly<Record<HeroKind, HeroArt>> = {
  brakka: { figure: BRAKKA, poses: BRAKKA_POSES, portrait: BRAKKA_PORTRAIT },
  rhea: { figure: RHEA, poses: RHEA_POSES, portrait: RHEA_PORTRAIT },
  gorm: { figure: GORM, poses: GORM_POSES, portrait: GORM_PORTRAIT },
};
