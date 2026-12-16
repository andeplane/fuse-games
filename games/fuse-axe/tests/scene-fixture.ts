import type { EnemyView, HeroView, WorldView } from "../src/engine/view.js";
import { VIEW_W } from "../src/engine/view-kit.js";
import { type Sprite } from "../src/render/pixel/sprite.js";
import {
  createSpriteBaker,
  type BakeOptions,
} from "../src/render/pixel/surface.js";
import type { Pen } from "../src/render/pen.js";
import { createScene, GO_SIGN, MARKER } from "../src/render/scene.js";
import { type MakeSurface, type PixelPaint } from "../src/render/surface.js";

export interface Fill {
  style: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface FakeImage {
  readonly id: number;
  readonly w: number;
  readonly h: number;
  readonly fills: Fill[];
}
export interface Blit {
  image: FakeImage;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export class FakePaint implements PixelPaint {
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  constructor(readonly fills: Fill[] = []) {}
  fillRect(x: number, y: number, w: number, h: number) {
    this.fills.push({ style: String(this.fillStyle), x, y, w, h });
  }
}

/** Enough of a 2D context for the scene, recording every call. */
export class RecordingPen extends FakePaint implements Pen<FakeImage> {
  readonly blits: Blit[] = [];
  /** Every fill and blit, in the order they were drawn. */
  readonly calls: (Fill | Blit)[] = [];
  override fillRect(x: number, y: number, w: number, h: number) {
    super.fillRect(x, y, w, h);
    this.calls.push(this.fills.at(-1)!);
  }
  drawImage(image: FakeImage, ...r: number[]) {
    const [sx = 0, sy = 0, sw = 0, sh = 0, dx = 0, dy = 0, dw = 0, dh = 0] = r;
    const blit = { image, sx, sy, sw, sh, dx, dy, dw, dh };
    this.blits.push(blit);
    this.calls.push(blit);
  }
}

export function fakeScene() {
  const images: FakeImage[] = [];
  const make: MakeSurface<FakeImage> = (w, h) => {
    const image = { id: images.length, w, h, fills: [] };
    images.push(image);
    // The backdrop's layers take the fast path; everything else is painted.
    return { image, paint: new FakePaint(image.fills), putPixels: () => {} };
  };
  return { images, scene: createScene(make) };
}
export const shared = fakeScene();
/** The fills a sprite bakes to, to tell which art a blit drew. */
export const reference = createSpriteBaker<FakeImage>((w, h) => {
  const image = { id: -1, w, h, fills: [] };
  return { image, paint: new FakePaint(image.fills) };
});
export const fillsOf = (sprite: Sprite, options?: BakeOptions) =>
  reference.bake(sprite, options).image.fills;

export const hero = (
  id: number,
  seat: number,
  x: number,
  y: number,
  more: Partial<HeroView> = {},
): HeroView => ({
  ...{ id, seat, kind: "brakka", x, y, z: 0, facing: 1 },
  ...{ anim: "idle", animStep: 0, hp: 60, maxHp: 60, lives: 3 },
  ...{ invulnerable: false, pots: 0, maxPots: 4, charge: 0, mounted: false },
  ...more,
});
export const enemy = (
  id: number,
  x: number,
  y: number,
  more: Partial<EnemyView> = {},
): EnemyView => ({
  ...{ id, kind: "ravager", tier: 0, x, y, z: 0, facing: 1 },
  ...{ anim: "idle", animStep: 0, hp: 4, maxHp: 4, flash: false },
  ...{ boss: false, enraged: false, mounted: false },
  ...more,
});
export const world = (more: Partial<WorldView>): WorldView => ({
  ...{ step: 0, camX: 0, heroes: [], enemies: [], fx: [], items: [] },
  ...{ spells: [], mounts: [], stage: 1, camp: false },
  ...{ wave: 0, waves: 5, locked: false, go: false, cleared: false },
  ...{ defeated: false, boss: null, sigils: [] },
  ...more,
});

/**
 * One frame on the shared scene, its blits sorted into the layers they belong to. The HUD (`hud.test.ts`) draws over
 * everything, after the grass in front, the last layer: what follows it but the GO sign is the HUD's.
 */
export function draw(view: WorldView, frame = 0, scene = shared.scene) {
  const pen = new RecordingPen();
  scene.draw(pen, view, frame);
  const is = (w: number, h: number) => (b: Blit) =>
    b.image.w === w && b.image.h === h;
  const shadow = (b: Blit) =>
    b.image.fills.length > 0 &&
    b.image.fills.every((f) => f.style.startsWith("rgba("));
  const layer = (b: Blit) => b.image.w >= VIEW_W;
  const [marker, sign] = [is(MARKER.w, MARKER.h), is(GO_SIGN.w, GO_SIGN.h)];
  let front = pen.blits.length - 1;
  while (front >= 0 && !layer(pen.blits[front]!)) front--;
  const field = pen.blits.slice(0, front + 1);
  return {
    pen,
    shadows: field.filter(shadow),
    markers: field.filter(marker),
    signs: pen.blits.filter(sign),
    // A spell's art and a charging hero's glow are pixel buffers (`spells.test.ts`), which paint no rectangles.
    sprites: field.filter(
      (b) =>
        !layer(b) &&
        !shadow(b) &&
        !marker(b) &&
        !sign(b) &&
        b.image.fills.length > 0,
    ),
    hud: pen.blits.slice(front + 1).filter((b) => !sign(b)),
  };
}
