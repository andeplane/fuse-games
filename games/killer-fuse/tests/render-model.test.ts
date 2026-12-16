import test from "node:test";
import assert from "node:assert/strict";
import { MAPS, MAP_IDS } from "../src/engine/index.js";
import { hiveSheet } from "../src/render/hud-model.js";
import {
  fitView,
  platformTiles,
  spans,
  wrapOffsets,
  type TileSheet,
} from "../src/render/layout.js";
import {
  REQUIRED_SHEETS,
  animationFrame,
  frameIndex,
  frameRect,
  parseManifest,
  sheetDuration,
  teamName,
  type SheetDef,
} from "../src/render/manifest.js";
import { manifest, rawManifest } from "./render-kit.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The real manifest with one asset replaced (or removed with `undefined`). */
function manifestWith(
  id: string,
  change: (asset: Record<string, unknown>) => unknown,
): unknown {
  const raw = rawManifest();
  assert.ok(isRecord(raw) && isRecord(raw.assets));
  const asset = raw.assets[id];
  assert.ok(isRecord(asset), id);
  const assets = { ...raw.assets, [id]: change({ ...asset }) };
  if (assets[id] === undefined) delete assets[id];
  return { ...raw, assets };
}

const sheetOf = (id: string): SheetDef => {
  const def = manifest().assets[id];
  assert.ok(def, id);
  return def;
};

test("the real manifest parses and has every sheet the renderer needs", () => {
  const art = manifest();
  assert.deepEqual(art.canvas, [480, 270]);
  for (const id of REQUIRED_SHEETS) assert.ok(art.assets[id], id);
  assert.equal(art.teams.cyan?.length, 4);
  assert.equal(art.teams.pink?.length, 4);
  assert.equal(sheetOf("worker-cyan").flash, "worker-flash");
  assert.ok(
    sheetOf("snail").saddle.length > 0,
    "the snail says where its rider sits",
  );
  assert.ok(sheetOf("bg-far").parallax !== sheetOf("bg-near").parallax);
  for (const { name, holes } of MAP_IDS.map((id) => MAPS[id]))
    for (const team of [0, 1]) {
      const id = hiveSheet(name, team, (sheet) => sheet in art.assets);
      assert.ok(id, `a hive wall for ${name}`);
      const hive = sheetOf(id);
      assert.ok((holes[team]?.length ?? 0) > 0, `${name}: holes to draw`);
      assert.ok(
        hive.hole && art.assets[hive.hole],
        `${id} names its hole sheet`,
      );
    }
  assert.ok("filled" in sheetOf("hive-hole-pink").frames);
  assert.equal(teamName(0), "cyan");
  assert.equal(teamName(1), "pink");
  assert.equal(teamName(-1), "cyan");
});

test("a broken manifest fails at load with the reason", () => {
  assert.throws(() => parseManifest(null), /not a manifest/);
  assert.throws(() => parseManifest({ assets: {} }), /not a manifest/);
  assert.throws(
    () => parseManifest({ assets: {}, teams: {} }),
    /no sheet worker-cyan/,
  );
  assert.throws(
    () => parseManifest(manifestWith("snail", () => undefined)),
    /no sheet snail/,
  );
  assert.throws(
    () => parseManifest(manifestWith("snail", () => "snail.png")),
    /snail is not a sheet/,
  );
  assert.throws(
    () =>
      parseManifest(
        manifestWith("snail", (asset) => ({ ...asset, width: "64" })),
      ),
    /snail\.width is not a number/,
  );
  assert.throws(
    () =>
      parseManifest(
        manifestWith("snail", (asset) => ({ ...asset, anchor: [1] })),
      ),
    /snail\.anchor is not a pair/,
  );
  assert.throws(
    () =>
      parseManifest(
        manifestWith("snail", (asset) => ({
          ...asset,
          animations: { crawl: { fps: 3 } },
        })),
      ),
    /snail\.crawl is not an animation/,
  );
  assert.throws(
    () =>
      parseManifest(
        manifestWith("snail", (asset) => ({ ...asset, frames: { idle: "0" } })),
      ),
    /snail\.frames\.idle is not a number/,
  );
  assert.throws(
    () =>
      parseManifest(
        manifestWith("snail", (asset) => ({ ...asset, saddle: [[0]] })),
      ),
    /snail\.saddle is not a pair/,
  );
  const raw = rawManifest();
  assert.ok(isRecord(raw));
  assert.throws(
    () => parseManifest({ ...raw, teams: { cyan: ["#000"] } }),
    /no cyan ramp/,
  );
  assert.throws(
    () => parseManifest({ ...raw, canvas: "big" }),
    /canvas is not a pair/,
  );
});

test("optional parts of a sheet have defaults", () => {
  const art = parseManifest(
    manifestWith("snail", (asset) => ({
      file: asset.file,
      width: asset.width,
      height: asset.height,
      frameWidth: asset.frameWidth,
      frameHeight: asset.frameHeight,
      frameCount: asset.frameCount,
      anchor: asset.anchor,
    })),
  );
  const snail = art.assets.snail;
  assert.ok(snail);
  assert.deepEqual(snail.frames, {});
  assert.deepEqual(snail.animations, {});
  assert.equal(snail.fps, 12);
  assert.equal(snail.flash, undefined);
  assert.deepEqual(snail.saddle, []);
  assert.equal(snail.parallax, 0);
  assert.deepEqual(snail.holes, []);
  assert.equal(snail.hole, undefined);
});

test("frames are cut from the sheet left to right, wrapping into rows", () => {
  const def: SheetDef = {
    ...sheetOf("worker-cyan"),
    width: 64,
    height: 48,
    frameWidth: 16,
    frameHeight: 24,
    frameCount: 7,
  };
  assert.deepEqual(frameRect(def, 0), { sx: 0, sy: 0, sw: 16, sh: 24 });
  assert.deepEqual(frameRect(def, 5), { sx: 16, sy: 24, sw: 16, sh: 24 });
  assert.deepEqual(
    frameRect(def, 99),
    frameRect(def, 6),
    "past the end is the last frame",
  );
  assert.deepEqual(frameRect(def, -3), frameRect(def, 0));
  assert.deepEqual(frameRect(def, 2.9), frameRect(def, 2));
  assert.deepEqual(frameRect({ ...def, width: 8, frameCount: 0 }, 3), {
    sx: 0,
    sy: 0,
    sw: 16,
    sh: 24,
  });
  assert.equal(frameIndex(def, "no such pose"), 0);
});

test("animations loop or hold, and a plain sheet plays through once", () => {
  const worker = sheetOf("worker-cyan");
  const run = worker.animations.run;
  assert.ok(run && run.loop);
  const count = run.frames.length;
  assert.equal(
    animationFrame(worker, "run", count / run.fps),
    animationFrame(worker, "run", 0),
    "a loop comes round",
  );
  assert.equal(
    animationFrame(worker, "run", -4),
    animationFrame(worker, "run", 0),
  );
  const held: SheetDef = {
    ...worker,
    animations: { once: { frames: ["run1", "run2"], fps: 10, loop: false } },
  };
  assert.equal(animationFrame(held, "once", 0.1), frameIndex(worker, "run2"));
  assert.equal(animationFrame(held, "once", 9), frameIndex(worker, "run2"));
  const burst = sheetOf("flap-puff");
  assert.equal(animationFrame(burst, "", 0), 0);
  assert.equal(animationFrame(burst, "", 1 / burst.fps), 1);
  assert.equal(animationFrame(burst, "", 60), burst.frameCount - 1);
  assert.equal(sheetDuration(burst), burst.frameCount / burst.fps);
  assert.equal(sheetDuration({ ...burst, fps: 0, frameCount: 3 }), 3);
});

test("the picture is scaled by whole pixels and centred", () => {
  assert.deepEqual(fitView(1920, 1080, 1), {
    scale: 4,
    width: 1920,
    height: 1080,
    cssWidth: 1920,
    cssHeight: 1080,
    left: 0,
    top: 0,
    smooth: false,
  });
  const tall = fitView(1000, 900, 1);
  assert.equal(tall.scale, 2);
  assert.equal(tall.left, 20);
  assert.equal(tall.top, 180);
  const retina = fitView(960, 540, 2);
  assert.equal(retina.scale, 4, "device pixels count, not CSS pixels");
  assert.equal(retina.cssWidth, 960);
  const upright = fitView(390, 844, 1);
  assert.equal(upright.scale, 1, "never drawn smaller than the art");
  assert.equal(
    upright.smooth,
    true,
    "but shown shrunk, whole, in a small host",
  );
  assert.equal(upright.cssWidth, 390);
  assert.equal(upright.left, 0);
  assert.equal(upright.top, (844 - (270 * 390) / 480) / 2);
  for (const [width, height] of [
    [0, 0],
    [-5, -5],
    [0, 500],
    [1e6, 1e6],
    [844, 390],
    [1, 1],
  ] as const) {
    const fit = fitView(width, height, 3);
    assert.ok(Number.isInteger(fit.scale) && fit.scale >= 1);
    assert.ok(fit.cssWidth <= Math.max(width, 480 / 3) + 1e-9, `${width}`);
    assert.ok(Number.isFinite(fit.left) && Number.isFinite(fit.top));
  }
  assert.equal(fitView(0, 0, 1).smooth, false, "a host with no size yet");
  assert.equal(fitView(960, 540, 0).scale, 2, "a bad pixel ratio counts as 1");
  assert.equal(fitView(960, 540, Number.NaN).scale, 2);
});

test("a window between whole scales is filled rather than left a third empty", () => {
  const laptop = fitView(1280, 720, 1);
  assert.equal(laptop.smooth, true);
  assert.equal(laptop.scale, 3, "drawn at the next whole scale");
  assert.equal(laptop.width, 1440);
  assert.equal(Math.round(laptop.cssWidth), 1280);
  assert.equal(Math.round(laptop.cssHeight), 720);
  assert.equal(Math.round(laptop.left), 0);
  const near = fitView(1000, 562, 1);
  assert.equal(near.smooth, false, "2.08 is close enough to 2 to stay crisp");
  assert.equal(near.scale, 2);
  assert.equal(near.cssWidth, 960);
  assert.equal(
    fitView(1280, 720, 2).smooth,
    false,
    "5.33 device pixels: 5 fills 94%",
  );
});

test("something over the seam is drawn on both sides", () => {
  assert.deepEqual(wrapOffsets(100, 120), [0]);
  assert.deepEqual(wrapOffsets(-6, 10), [0, 480]);
  assert.deepEqual(wrapOffsets(470, 486), [0, -480]);
  assert.deepEqual(wrapOffsets(-4, 104, 100), [0, 100, -100]);
});

const SHEET: TileSheet = {
  tile: 8,
  has: (frame) => frame !== "missing" && !frame.startsWith("ledge"),
  rows: (frame) => (frame.startsWith("slab") ? 7 : 5),
};
const withLedge: TileSheet = { ...SHEET, has: () => true };

test("a run of tiles ends in caps, and the last middle is the one cut short", () => {
  assert.deepEqual(spans(0, 0, 8), []);
  const run = spans(96, 29, 8);
  assert.deepEqual(
    run.map((span) => [span.part, span.at, span.offset, span.size]),
    [
      ["start", 96, 0, 8],
      ["middle", 104, 0, 8],
      ["middle", 112, 0, 5],
      ["end", 117, 0, 8],
    ],
  );
  assert.deepEqual(
    run.map((span) => span.index),
    [0, 0, 1, 0],
  );
  assert.deepEqual(
    spans(10, 14, 8).map((span) => [
      span.part,
      span.at,
      span.offset,
      span.size,
    ]),
    [
      ["start", 10, 0, 7],
      ["end", 17, 1, 7],
    ],
    "shorter than two tiles: half of each cap",
  );
  assert.deepEqual(
    spans(0, 3, 8, false, true).map((span) => [
      span.part,
      span.offset,
      span.size,
    ]),
    [["end", 5, 3]],
    "a sliver against the wrap is the far edge of the end cap",
  );
  assert.deepEqual(
    spans(0, 1, 8).map((span) => span.part),
    ["start"],
  );
  assert.deepEqual(
    spans(0, 20, 8, false, false).map((span) => [span.part, span.size]),
    [
      ["middle", 8],
      ["middle", 8],
      ["middle", 4],
    ],
  );
  assert.deepEqual(
    spans(0, 12, 8, true, false).map((span) => [span.part, span.size]),
    [
      ["start", 8],
      ["middle", 4],
    ],
  );
});

test("a platform's tiles follow from its shape", () => {
  const ledge = platformTiles({ x: 96, y: 214, w: 72, h: 6 }, SHEET);
  assert.equal(ledge.length, 9);
  assert.equal(ledge[0]?.frame, "slabLeft");
  assert.equal(ledge.at(-1)?.frame, "slabRight");
  assert.equal(ledge.at(-1)?.x, 96 + 72 - 8);
  assert.ok(
    ledge.every((piece) => piece.h === 7 && piece.y === 214),
    "as tall as the slab's art: the fringe hangs under the solid rows",
  );
  assert.ok(ledge.some((piece) => piece.frame === "slabLamp"));
  const edge = platformTiles({ x: 0, y: 214, w: 52, h: 6 }, SHEET);
  assert.equal(
    edge[0]?.frame,
    "slab",
    "no cap against the screen edge: it continues across the wrap",
  );
  assert.equal(edge.at(-1)?.frame, "slabRight");
  assert.equal(edge.at(-2)?.w, 4, "an odd width cuts the last middle short");
  const right = platformTiles({ x: 440, y: 100, w: 40, h: 6 }, SHEET);
  assert.equal(right[0]?.frame, "slabLeft");
  assert.equal(right.at(-1)?.frame, "slab");
  const ground = platformTiles({ x: 0, y: 265, w: 480, h: 5 }, SHEET);
  assert.equal(ground.length, 60);
  assert.ok(ground.every((piece) => piece.frame.startsWith("track")));
  assert.ok(ground.every((piece) => piece.h === 5));
  assert.equal(
    platformTiles({ x: 10, y: 50, w: 40, h: 5 }, withLedge)[1]?.frame,
    "ledge",
    "a platform no thicker than the ledge art takes it",
  );
  assert.equal(
    platformTiles({ x: 10, y: 50, w: 40, h: 6 }, withLedge)[1]?.frame,
    "slab",
  );
  const bare: TileSheet = { ...SHEET, has: (frame) => frame === "slab" };
  assert.deepEqual(
    [
      ...new Set(
        platformTiles({ x: 96, y: 214, w: 72, h: 6 }, bare).map((p) => p.frame),
      ),
    ],
    ["slab"],
    "a sheet without caps or lamps still draws",
  );
  const custom = platformTiles({ x: 0, y: 8, w: 16, h: 4 }, SHEET, 16, 12);
  assert.deepEqual(
    custom.map((piece) => piece.frame),
    ["track", "track"],
  );
});

test("a thick rectangle is a block with a top, a bottom and sides", () => {
  const block = platformTiles({ x: 235, y: 75, w: 10, h: 15 }, SHEET);
  assert.deepEqual(
    block.map((piece) => [piece.frame, piece.x, piece.y, piece.w, piece.h]),
    [
      ["topLeft", 235, 75, 5, 8],
      ["topRight", 240, 75, 5, 8],
      ["bottomLeft", 235, 83, 5, 7],
      ["bottomRight", 240, 83, 5, 7],
    ],
  );
  assert.equal(block[1]?.sx, 3, "the far edge of the right cap");
  assert.equal(block[2]?.sy, 1, "the lower edge of the bottom row");
  const wall = platformTiles({ x: 0, y: 0, w: 3, h: 118 }, SHEET);
  assert.equal(wall[0]?.frame, "topRight");
  assert.ok(wall.some((piece) => piece.frame === "right"));
  assert.equal(wall.at(-1)?.frame, "bottomRight");
  assert.ok(wall.every((piece) => piece.w === 3 && piece.sx === 5));
  const big = platformTiles({ x: 100, y: 100, w: 32, h: 32 }, SHEET);
  assert.equal(big.filter((piece) => piece.frame === "middle").length, 4);
  assert.equal(big.length, 16);
});

test("every platform of every map is covered exactly by its tiles", () => {
  for (const id of MAP_IDS)
    for (const rect of MAPS[id].platforms) {
      const pieces = platformTiles(rect, SHEET);
      const thick = rect.h > SHEET.tile;
      const area = pieces.reduce((sum, piece) => sum + piece.w * piece.h, 0);
      const rows = thick ? rect.h : (pieces[0]?.h ?? 0);
      assert.equal(area, rect.w * rows, `map ${id} ${JSON.stringify(rect)}`);
      assert.ok(pieces.every((piece) => piece.x >= rect.x));
      assert.ok(pieces.every((piece) => piece.x + piece.w <= rect.x + rect.w));
    }
});
