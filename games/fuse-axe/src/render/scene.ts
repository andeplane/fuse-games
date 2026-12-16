import type { WorldView } from "../engine/view.js";
import { createHud, type HudSeats } from "./hud.js";
import { type Pen } from "./pen.js";
import { createSpriteBaker } from "./pixel/surface.js";
import { createSpells } from "./spells/index.js";
import type { MakeSurface } from "./surface.js";
import { createStages } from "./scene-backdrop.js";
import { createLooks, crownHeight } from "./scene-looks.js";
import { createShadows } from "./scene-shadows.js";
import { figures, project } from "./scene-figures.js";
import { drawFigures, drawSigils, drawImpacts } from "./scene-paint.js";
import { drawMarkers, drawGo } from "./scene-markers.js";

/**
 * The game's picture: one native 320 × 180 frame of the engine's view, drawn in layers — the stage's backdrop (one
 * without art of its own draws Stage 1's, scrolled across the stage's longer or shorter road: `scenery`; camp its
 * night clearing, `backdrop/camp.ts`); every
 * figure's shadow on the floor; heroes, enemies, beasts and items on the floor by depth (further up the floor first,
 * then lower before higher, then by id), camp's fire among them by its row (the backdrop's `prop`), each flipped to
 * its facing, an enemy flashing in hit-stop and blinking out when
 * defeated, a beast's rider astride its saddle over it, a hero blinking while it is invulnerable and an item before it
 * vanishes; an ogre's shockwave cracking the
 * floor under the figures and bursting dust over them, and an enraged ogre's steam, drawn with it (`ogre-fx.ts`);
 * Vorhal's sigils glowing on the floor under the figures and their pillars of fire among them (`vorhal-fx.ts`); the hit sparks; the
 * grass in front; the spells playing (`spells/`), a charging or casting hero glowing behind its sprite and the field
 * shaking a moment at a spell's blow; a flashing GO → when the road ahead opens; and over it all the HUD (`hud.ts`),
 * naming each seat's player from `seats` (the room's names, which the world does not hold). It only draws: positions
 * come from the view (the app blends two ticks for smooth motion), and `frame`, a 60 Hz count, moves only scenery, the
 * spells' flicker, the steam's drift and the HUD's health trails.
 *
 * Every sprite, shadow, sign and label is painted once into a surface from `make` and reused, so a frame is blits
 * and a few spark and bar pixels, and (for the 24 steps of an ogre's shockwave, or while one steams) a few hundred
 * flat rectangles of its crack, shards and dust.
 */
export interface Scene<Image> {
  draw(
    pen: Pen<Image>,
    view: WorldView,
    frame: number,
    seats?: HudSeats,
    viewport?: {
      gutterX: number;
      gutterY: number;
      clip(): void;
      restore(): void;
    },
  ): void;
}
export function createScene<Image>(make: MakeSurface<Image>): Scene<Image> {
  const stage = createStages(make);
  const baker = createSpriteBaker(make);
  const shadows = createShadows(make);
  const crown = crownHeight();
  const lookOf = createLooks();
  const hud = createHud(make, baker);
  const spells = createSpells(make);
  return {
    draw(pen, view, frame, seats, viewport) {
      const { field, backdrop, backX, gutterX, camX } = stage(
        pen,
        view,
        frame,
        viewport,
      );
      // Scenery continues into the extended picture. New enemies and projectiles become visible at the same edge
      // on every device, even when a spell moves the field for a frame.
      viewport?.clip();
      const at = project(camX);
      const looks = lookOf(view.heroes);
      const standing = figures(view, frame, { at, looks, crown });
      shadows(field, standing);
      spells.ground(field, view, frame);
      drawSigils(field, baker, view, frame);
      for (const hero of view.heroes) {
        const { y, z, sx } = at(hero);
        const top = crown(looks.get(hero.id)!.figure);
        spells.aura(field, hero, sx, y - z, top, frame);
      }
      drawFigures(field, baker, standing, { frame, camX, backdrop });
      drawMarkers(field, baker, standing);
      drawImpacts(field, view);
      viewport?.restore();
      backdrop.drawFront(field, backX, gutterX);
      viewport?.clip();
      spells.draw(field, view, frame);
      viewport?.restore();
      if (view.go) drawGo(pen, baker, frame);
      hud.draw(pen, view, frame, looks, seats);
    },
  };
}

export { ENEMY_ART } from "./scene-enemies.js";
export { MOUNT_ART, TELEGRAPH } from "./scene-mounts.js";
export {
  ITEM_ART,
  ITEM_SHADE,
  BLINK_STEPS,
  deadShows,
} from "./scene-figures.js";
export { SHADOW_RX, shadowRadius } from "./scene-shadows.js";
export { createLooks, heroLooks, type HeroLook } from "./scene-looks.js";
export {
  GO_SIGN,
  GO_AT,
  GO_FLASH,
  MARKER,
  MARKER_GAP,
} from "./scene-markers.js";
export { scenery } from "./scene-backdrop.js";
