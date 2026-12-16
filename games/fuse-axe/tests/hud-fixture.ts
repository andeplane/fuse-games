import type { HeroView, WorldView } from "../src/engine/view.js";
import { GLYPH_H, paintText } from "../src/render/font.js";
import { createHud, type HudSeats, type Looks } from "../src/render/hud.js";
import type { Pen } from "../src/render/pen.js";
import { createSpriteBaker } from "../src/render/pixel/surface.js";
import type { MakeSurface, PixelPaint } from "../src/render/surface.js";

export interface Fill {
  style: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface FakeImage {
  readonly w: number;
  readonly h: number;
  readonly fills: Fill[];
}
export class FakePaint implements PixelPaint {
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  constructor(readonly fills: Fill[] = []) {}
  fillRect(x: number, y: number, w: number, h: number) {
    this.fills.push({ style: String(this.fillStyle), x, y, w, h });
  }
}
/** Enough of a 2D context for the HUD, recording every call. */
export class RecordingPen extends FakePaint implements Pen<FakeImage> {
  readonly blits: { image: FakeImage; w: number; h: number; x: number; y: number }[] = []; // prettier-ignore
  drawImage(image: FakeImage, ...r: number[]) {
    const [, , w = 0, h = 0, x = 0, y = 0] = r;
    this.blits.push({ image, w, h, x, y });
  }
}
/** Surfaces that record what is painted into them, and every one made. */
export function fakeMake() {
  const images: FakeImage[] = [];
  const make: MakeSurface<FakeImage> = (w, h) => {
    const image = { w, h, fills: [] };
    images.push(image);
    return { image, paint: new FakePaint(image.fills), putPixels: () => {} };
  };
  return { images, make };
}
export function fakeHud() {
  const { images, make } = fakeMake();
  const hud = createHud(make, createSpriteBaker(make));
  /** One frame of the HUD alone, every hero in its own colours unless `looks` says otherwise. */
  const draw = (
    view: WorldView,
    frame = 0,
    seats?: HudSeats,
    looks: Looks = new Map(),
  ) => {
    const pen = new RecordingPen();
    hud.draw(pen, view, frame, looks, seats);
    return pen;
  };
  return { images, draw };
}

export const hero = (
  id: number,
  seat: number,
  more: Partial<HeroView> = {},
): HeroView => ({
  ...{ id, seat, kind: "brakka", x: 100, y: 140, z: 0, facing: 1 },
  ...{ anim: "idle", animStep: 0, hp: 60, maxHp: 60, lives: 3 },
  ...{ invulnerable: false, pots: 0, maxPots: 4, charge: 0, mounted: false },
  ...more,
});
export const out = (id: number, seat: number) =>
  hero(id, seat, { anim: "out", lives: 0, hp: 0 });
export const world = (heroes: HeroView[]): WorldView => ({
  ...{ step: 0, camX: 0, heroes, enemies: [], fx: [], items: [], spells: [] },
  mounts: [],
  ...{ stage: 1, wave: 0, waves: 5, locked: false, go: false, cleared: false },
  camp: false,
  ...{ defeated: false, boss: null, sigils: [] },
});

/** The blits of `text` written in `color`, known by what the font paints for it. */
export const labels = (pen: RecordingPen, text: string, color: string) => {
  const paint = new FakePaint();
  paintText(paint, text, 0, 0, color);
  const fills = JSON.stringify(paint.fills);
  return pen.blits.filter(
    (b) => b.image.h === GLYPH_H && JSON.stringify(b.image.fills) === fills,
  );
};
export const wrote = (pen: RecordingPen, text: string, color: string) =>
  labels(pen, text, color).length;
