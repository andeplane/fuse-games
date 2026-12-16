import test from "node:test";
import assert from "node:assert/strict";
import type Phaser from "phaser";
import {
  createReferenceArt,
  poseAxis,
} from "../src/app/arena/reference-art.js";
import { renderSnapshot } from "../src/app/arena/interpolate.js";
import { truckNames, type ArenaFrame } from "../src/app/arena/frame.js";
import { fuseDriversView, trackFor } from "../src/game/index.js";
import { started } from "./fixtures/fuseDrivers.js";
import { defined } from "./fixtures/defined.js";

const WIDTH = 320,
  HEIGHT = 200;

// Deliberately synthetic. A red channel records each palette index and
// every body is a single opaque pixel at the projected truck position.
function diagnosticPack(): Parameters<typeof createReferenceArt>[1] {
  const blank = btoa("\0".repeat(WIDTH * HEIGHT));
  const track = { pixels: blank, mask: "", counter: 12 * WIDTH + 2 };
  const point = { width: 1, x: 15, y: 14, pixels: btoa("\x04") };
  return {
    version: 1,
    palette: Array.from({ length: 16 }, (_, index) => [index, 0, 0]).flat(),
    poses: Array.from({ length: 25 }, () => Array<number>(32).fill(0)),
    tracks: Array<typeof track>(8).fill(track),
    trucks: Array<typeof point>(412).fill(point),
    shadows: Array<typeof point>(32).fill({ ...point, pixels: "" }),
    clipHeights: Array<number>(8).fill(-1),
  };
}

function renderer() {
  const pixels = new Map<string, Uint8ClampedArray>();
  const visibility: boolean[] = [];
  function createCanvas(key: string, ...size: [width: number, height: number]) {
    assert.deepEqual(size, [WIDTH, HEIGHT]);
    const context = {
      createImageData: () => ({
        data: new Uint8ClampedArray(4 * WIDTH * HEIGHT),
      }),
      putImageData(image: { data: Uint8ClampedArray }) {
        pixels.set(key, image.data.slice());
      },
    };
    return {
      key,
      getContext: () => context,
      setFilter(value: number) {
        assert.equal(value, 1);
      },
      refresh() {},
    };
  }
  function image() {
    return {
      setOrigin() {
        return this;
      },
      setScale() {
        return this;
      },
      setDepth() {
        return this;
      },
      setVisible(shown: boolean) {
        visibility.push(shown);
      },
    };
  }
  const scene = {
    textures: { createCanvas },
    add: { image },
  } as unknown as Phaser.Scene;
  function sample(layer: string, [x, y]: readonly [x: number, y: number]) {
    const rgba = defined(pixels.get(layer), layer);
    const index = 4 * (y * WIDTH + x);
    return [...rgba.slice(index, index + 4)];
  }
  return { scene, visibility, sample };
}

function grid(): ArenaFrame {
  const room = started();
  const race = defined(room.race, "race");
  const view = fuseDriversView(room);
  // 1024×512 playfield maps to a 320×200 texture.
  const poses = renderSnapshot(undefined, race, 1).map((pose, slot) => ({
    ...pose,
    x: 320 * (slot + 1),
    y: 256,
  }));
  return {
    view,
    race,
    poses,
    previous: undefined,
    alpha: 1,
    track: trackFor(race.trackName),
    focus: 0,
    newTick: true,
    names: truckNames(view, race.trucks.length),
  };
}

test("wheel slopes use the signed high byte and clamp to five poses", () => {
  assert.deepEqual(
    [-11, -7, -6, -3, -2, 1, 2, 5, 6, 12].map((delta) => poseAxis(delta << 8)),
    [0, 0, 1, 1, 2, 2, 3, 3, 4, 4],
  );
});

test("local art rejects incompatible packs before creating textures", () => {
  const { scene } = renderer();
  const pack = diagnosticPack();
  assert.throws(
    () => createReferenceArt(scene, { ...pack, version: 2 }),
    /Unrecognized/,
  );
  assert.throws(
    () => createReferenceArt(scene, { ...pack, tracks: [] }),
    /Unrecognized/,
  );
});

test("the two local layers share visibility and clear old body pixels on every frame", () => {
  const { scene, sample, visibility } = renderer();
  const art = createReferenceArt(scene, diagnosticPack());
  art.setVisible(false);
  art.setVisible(true);
  assert.deepEqual(visibility, [false, false, true, true]);
  const frame = grid();
  art.paint(frame);
  assert.deepEqual(
    sample("fd-local-reference", [7, 13]),
    [12, 0, 0, 255],
    "first lap digit",
  );
  assert.deepEqual(sample("fd-local-trucks", [100, 100]), [11, 0, 0, 255]);
  assert.deepEqual(sample("fd-local-trucks", [200, 100]), [7, 0, 0, 255]);
  art.paint({ ...frame, poses: [] });
  assert.deepEqual(sample("fd-local-trucks", [100, 100]), [0, 0, 0, 0]);
  assert.deepEqual(sample("fd-local-reference", [100, 100]), [0, 0, 0, 255]);
});
