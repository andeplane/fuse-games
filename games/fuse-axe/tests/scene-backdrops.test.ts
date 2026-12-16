import test from "node:test";
import assert from "node:assert/strict";
import type { HeroView, WorldView } from "../src/engine/view.js";
import {
  VIEW_H,
  VIEW_W,
  cameraEndPx,
  stageLengthPx,
} from "../src/engine/view-kit.js";
import { createBackdrop } from "../src/render/backdrop/backdrop.js";
import { FIRE, FLAME } from "../src/render/backdrop/camp.js";
import {
  CRYPT_END,
  CRYPT_LENGTH,
} from "../src/render/backdrop/drowned-crypt.js";
import { KEEP_END, KEEP_LENGTH } from "../src/render/backdrop/vorhals-keep.js";
import { scenery } from "../src/render/scene.js";
import { paintPixels, type PixelPaint } from "../src/render/surface.js";
import {
  FakePaint,
  RecordingPen,
  fakeScene,
  hero,
  world,
  draw,
} from "./scene-fixture.js";

/** A paint that writes into an RGBA buffer, to read back what `paintPixels` drew. */
class RasterPaint implements PixelPaint {
  fillStyle: string | CanvasGradient | CanvasPattern = "";
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
  constructor(
    readonly width: number,
    height: number,
  ) {
    this.rgba = new Uint8ClampedArray(width * height * 4);
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const style = String(this.fillStyle);
    const rgba = style.startsWith("#")
      ? [1, 3, 5].map((i) => parseInt(style.slice(i, i + 2), 16)).concat(255)
      : style
          .slice(5, -1)
          .split(",")
          .map((v, i) => (i < 3 ? Number(v) : Math.round(Number(v) * 255)));
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++)
        this.rgba.set(rgba, (j * this.width + i) * 4);
  }
}

test("the backdrop painted through a plain surface matches its pixel buffers exactly", () => {
  const sources: Uint8ClampedArray[] = [];
  createBackdrop<null>(
    () => ({
      image: null,
      paint: new FakePaint(),
      putPixels: (rgba) => void sources.push(rgba),
    }),
    1,
  );
  const painted: RasterPaint[] = [];
  createBackdrop<null>((w, h) => {
    const paint = new RasterPaint(w, h);
    painted.push(paint);
    return { image: null, paint };
  }, 1);
  assert.equal(painted.length, sources.length);
  painted.forEach((paint, i) =>
    assert.ok(
      Buffer.from(paint.rgba).equals(Buffer.from(sources[i]!)),
      `layer ${i}`,
    ),
  );
  // A half-transparent pixel keeps its alpha; runs of one colour are one rectangle; clear pixels draw nothing.
  const rgba = new Uint8ClampedArray([
    ...[10, 20, 30, 255, 10, 20, 30, 255, 0, 0, 0, 0],
    ...[255, 0, 0, 128, 0, 0, 0, 0, 1, 2, 3, 255],
  ]);
  const paint = new RasterPaint(3, 2);
  const calls = new FakePaint();
  paintPixels(paint, 3, rgba);
  paintPixels(calls, 3, rgba);
  assert.deepEqual(paint.rgba, rgba);
  assert.deepEqual(
    calls.fills.map((f) => [f.style, f.x, f.y, f.w]),
    [
      ["#0a141e", 0, 0, 2],
      [`rgba(255, 0, 0, ${128 / 255})`, 0, 1, 1],
      ["#010203", 2, 1, 1],
    ],
  );
});

test("Wyrmbone Pass draws its own backdrop at the camera as it is, a stage without art Stage 1's, and no stage throws", () => {
  const layers = (view: WorldView) =>
    draw(view).pen.blits.filter((b) => b.image.w >= VIEW_W);
  for (const stage of [2, 3, 4, 5, 0, -1, 1.5, Number.NaN])
    assert.doesNotThrow(() => draw(world({ stage, camX: 100 })), `${stage}`);
  // Its road is the stage's whole length, scrolled with the floor out to the skull gate.
  const end = cameraEndPx(2);
  const road = (camX: number) =>
    layers(world({ stage: 2, camX })).find(
      (b) => b.image.w === stageLengthPx(2),
    );
  assert.equal(road(0)?.sx, 0);
  assert.equal(road(end)?.sx, end);
  assert.notDeepEqual(layers(world({ stage: 2 })), layers(world({ stage: 1 })));
  assert.deepEqual(scenery(2, 700), { art: 2, camX: 700 });
  assert.deepEqual(scenery(1, 500), { art: 1, camX: 500 });
  assert.deepEqual(scenery(5, 500), { art: 1, camX: 500 }, "an unknown one");
  assert.deepEqual(layers(world({ stage: 5 })), layers(world({ stage: 1 })));
});

test("Stage 4 draws Vorhal's Keep at the camera as it is, out to the throne room, not Stage 1's village", () => {
  const layers = (stage: number, camX = 0) =>
    draw(world({ stage, camX })).pen.blits.filter((b) => b.image.w >= VIEW_W);
  const road = (camX: number) =>
    layers(4, camX).find((b) => b.image.w === stageLengthPx(4));
  assert.equal(road(0)?.sx, 0);
  assert.equal(road(KEEP_END)?.sx, KEEP_END);
  const images = (stage: number) => layers(stage).map((b) => b.image);
  for (const other of [1, 2, 3]) {
    const theirs = new Set(images(other));
    assert.ok(
      images(4).every((image) => !theirs.has(image)),
      `${other}`,
    );
  }
  assert.deepEqual(scenery(4, KEEP_END), { art: 4, camX: KEEP_END });
});

test("Stage 3 draws the Drowned Crypt at the camera as it is, out to its great doors", () => {
  const layers = (stage: number, camX = 0) =>
    draw(world({ stage, camX })).pen.blits.filter((b) => b.image.w >= VIEW_W);
  const road = (camX: number) =>
    layers(3, camX).find((b) => b.image.w === CRYPT_LENGTH);
  assert.equal(road(0)?.sx, 0);
  assert.equal(road(CRYPT_END)?.sx, CRYPT_END);
  const images = (stage: number) => layers(stage).map((b) => b.image);
  for (const other of [1, 2]) {
    const theirs = new Set(images(other));
    assert.ok(
      images(3).every((image) => !theirs.has(image)),
      `${other}`,
    );
  }
  assert.deepEqual(scenery(3, 700), { art: 3, camX: 700 });
});

test("every stage's backdrop is baked with the scene, so no frame stalls baking one as its stage begins", () => {
  const { images, scene } = fakeScene();
  const wide = () => images.filter((image) => image.w >= VIEW_W).length;
  const baked = wide();
  for (const length of [stageLengthPx(1), stageLengthPx(2), CRYPT_LENGTH])
    assert.ok(
      images.some((image) => image.w === length),
      `a ${length} px road`,
    );
  // Wyrmbone Pass's, the crypt's and the keep's roads are all five screens long: three of that width.
  assert.equal(
    images.filter((image) => image.w === KEEP_LENGTH).length,
    3,
    "the keep's road is baked with the scene",
  );
  for (const stage of [1, 2, 3, 4, 3, 2, 1, Number.NaN])
    draw(world({ stage, camX: 100 }), 0, scene);
  assert.equal(wide(), baked, "drawing a stage baked a layer");
});

test("camp draws its own night clearing, baked with the scene, and a stage its own backdrop", () => {
  const { images, scene } = fakeScene();
  const wide = () => images.filter((image) => image.w >= VIEW_W).length;
  const baked = wide();
  const camp = (frame: number, more: Partial<WorldView> = {}) =>
    draw(world({ camp: true, ...more }), frame, scene).pen;
  const layers = (pen: RecordingPen) =>
    pen.blits.filter((b) => b.image.w >= VIEW_W).map((b) => [b.image.id, b.sx]);
  const stage = (stage: number) =>
    layers(draw(world({ stage, camX: 90 }), 0, scene).pen);
  // Whatever stage it follows and wherever the view says the camera is, camp is one screen at rest.
  const clearing = layers(camp(0));
  for (const more of [{ stage: 2, camX: 90 }, { stage: 3 }, { camX: NaN }])
    assert.deepEqual(layers(camp(0, more)), clearing, JSON.stringify(more));
  assert.ok(clearing.every(([, sx]) => sx === 0));
  // A stage draws its own backdrop at its camera, none of it camp's, and camp none of a stage's.
  for (const each of [stage(1), stage(2), stage(3)]) {
    assert.ok(
      each.some(([, sx]) => sx !== 0),
      "a stage scrolls",
    );
    const ids = new Set(each.map(([id]) => id));
    assert.ok(clearing.every(([id]) => !ids.has(id)));
  }
  assert.notDeepEqual(stage(1), stage(2));
  for (const frame of [-5, Number.NaN, Infinity, 1e9])
    assert.doesNotThrow(() => camp(frame), `frame ${frame}`);
  // The flames and their light flicker frame to frame, each fill a whole pixel's rectangle on screen.
  const fills = (frame: number) => camp(frame).fills;
  assert.notDeepEqual(fills(0), fills(7));
  for (const frame of [0, 7, 1e9])
    for (const f of fills(frame))
      assert.ok(
        f.x >= 0 && f.x + f.w <= VIEW_W && f.y >= 0 && f.y + f.h <= VIEW_H,
        `frame ${frame}: ${JSON.stringify(f)}`,
      );
  assert.equal(wide(), baked, "drawing camp baked no layer");
});

test("camp's fire stands among the figures: in front of one behind it, behind one in front", () => {
  const flame = new Set<string>(FLAME);
  const order = (...heroes: HeroView[]) => {
    const { pen, sprites } = draw(world({ camp: true, heroes }), 12);
    const fire = pen.calls.findIndex(
      (c) => "style" in c && flame.has(c.style) && c.y + c.h <= FIRE.y,
    );
    assert.ok(fire >= 0, "the fire is drawn");
    return sprites.map((s) => pen.calls.indexOf(s) < fire);
  };
  const [behind, before] = [FIRE.y - 6, FIRE.y + 18];
  assert.deepEqual(
    order(hero(1, 0, FIRE.x, behind), hero(2, 1, FIRE.x + 4, before)),
    [true, false],
  );
  assert.deepEqual(order(hero(1, 0, FIRE.x, behind)), [true], "the last");
  assert.deepEqual(order(hero(1, 0, FIRE.x, before)), [false], "the first");
  assert.deepEqual(order(), [], "with nobody there");
  // A figure on the fire's own row is drawn before it, as one further up the floor would be.
  assert.deepEqual(order(hero(1, 0, FIRE.x - 30, FIRE.y)), [true]);
});
