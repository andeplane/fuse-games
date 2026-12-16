import type { WorldView } from "../engine/view.js";
import { type Backdrop } from "./backdrop/backdrop.js";
import { drawFlame } from "./drake-fx.js";
import { drawCracks, drawShards, drawSteam } from "./ogre-fx.js";
import { sigilSprite } from "./vorhal-fx.js";
import { blit, type Pen } from "./pen.js";
import { drawSpark } from "./sparks.js";
import type { SpriteBaker } from "./pixel/surface.js";
import type { Standing } from "./scene-figures.js";

export function drawFigures<Image>(
  field: Pen<Image>,
  baker: SpriteBaker<Image>,
  standing: readonly Standing[],
  {
    frame,
    camX,
    backdrop,
  }: { frame: number; camX: number; backdrop: Backdrop<Image> },
) {
  // Camp's fire stands among the figures: after those further up the floor, before those in front of it.
  let prop = backdrop.prop;
  for (const each of standing) {
    const { y, z, sx, sprite, options, lit, steam, flame } = each;
    if (prop && y > prop.y) {
      prop.draw(field, frame);
      prop = undefined;
    }
    if (!lit) continue;
    const b = baker.bake(sprite, options);
    blit(field, b.image, b.w, b.h, sx - b.ax, y - z - b.ay);
    if (steam) drawSteam(field, steam.enemy, steam.crown, camX, frame);
    if (flame) drawFlame(field, baker, flame.mount, flame.frame, camX);
  }
  prop?.draw(field, frame);
}
export function drawSigils<Image>(
  field: Pen<Image>,
  baker: SpriteBaker<Image>,
  view: WorldView,
  frame: number,
) {
  const camX = view.camX;
  drawCracks(field, view.enemies, camX);
  for (const { x, y, age } of view.sigils) {
    const sigil = sigilSprite(age, frame);
    if (!sigil) continue;
    const b = baker.bake(sigil);
    blit(field, b.image, b.w, b.h, Math.floor(x - camX) - b.ax, Math.floor(y) - b.ay); // prettier-ignore
  }
}
export function drawImpacts<Image>(field: Pen<Image>, view: WorldView) {
  const camX = view.camX;
  drawShards(field, view.enemies, camX);
  for (const fx of view.fx) drawSpark(field, fx, camX);
}
