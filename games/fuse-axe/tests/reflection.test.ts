import assert from "node:assert/strict";
import test from "node:test";
import { Raster, rgbAt } from "../src/render/backdrop/kit.js";
import { halfLight, reflect } from "../src/render/backdrop/reflection.js";

test("reflection flips rows, halves each RGB channel and leaves transparent source pixels clear", () => {
  const image = new Raster(3, 10, 4);
  image.px(1, 10, 0x010307);
  image.px(1, 11, 0xff8041);
  image.px(2, 10, 0x000000);
  reflect(image, {
    left: 1,
    right: 3,
    line: 12,
    bottom: 14,
    density: 1,
    fade: 0,
    source: (x, y) => rgbAt(image, x, y),
  });
  assert.equal(rgbAt(image, 1, 12), 0x7f4020);
  assert.equal(rgbAt(image, 1, 13), 0x000103);
  assert.equal(rgbAt(image, 2, 12), -1);
  assert.equal(rgbAt(image, 2, 13), 0);
});

test("a floor blends reflected light only within its span and fades with depth", () => {
  const floor = new Raster(3, 0, 3);
  floor.rect(0, 0, 3, 3, 0x080604);
  reflect(floor, {
    left: 1,
    right: 2,
    line: 1,
    bottom: 3,
    density: 1,
    fade: 1,
    source: () => 0x020406,
    blend: (light, x, y) => light + halfLight(rgbAt(floor, x, y)),
  });
  assert.equal(rgbAt(floor, 1, 1), 0x050505);
  assert.equal(rgbAt(floor, 1, 2), 0x080604);
  assert.equal(rgbAt(floor, 0, 1), 0x080604);
  assert.equal(rgbAt(floor, 2, 1), 0x080604);
});
