import assert from "node:assert/strict";
import test from "node:test";
import { imageOf, pairedSites, Rand } from "../tools/mapgen/placement.js";
import {
  sealBorder,
  connectedGround,
  coverDisconnected,
} from "../tools/mapgen/connectivity.js";

test("factory doors face south even when the paired site is rotated", () => {
  const map = { width: 8, height: 10, symmetry: "rotate" as const };
  const sites = pairedSites(
    {
      width: map.width,
      get: () => ".",
      image: (p) => imageOf(map, p.x, p.y),
    },
    new Rand(1),
  );
  const factory = { x: 2, y: 3 };
  assert.ok(sites.free(factory, "factory"));
  sites.claim(factory, "factory");
  assert.ok(!sites.free({ x: 2, y: 4 }), "western factory door");
  assert.ok(!sites.free({ x: 5, y: 7 }), "eastern factory door");
  assert.ok(
    sites.free({ x: 5, y: 4 }),
    "a position two rows north stays clear",
  );
});

test("a blocked exit rules out a factory without blocking a single tile", () => {
  const map = { width: 8, height: 10, symmetry: "rotate" as const };
  const sites = pairedSites(
    {
      width: map.width,
      westEnd: map.width / 2,
      get: (x, y) => (x === 5 && y === 7 ? "#" : "."),
      image: (p) => imageOf(map, p.x, p.y),
    },
    new Rand(1),
  );
  const tile = { x: 2, y: 3 };
  assert.ok(sites.free(tile));
  assert.ok(!sites.free(tile, "factory"));
  assert.ok(!sites.free({ x: 5, y: 6 }), "only the western half is drawn");
});

test("a bridge connects open tiles but diagonal corners and water still block access", () => {
  const grid = Array.from(
    [".....", "..=..", ".##..", ".~.#.", "....."].join(""),
  );
  const width = 5;
  sealBorder(grid, width);
  const reached = connectedGround(grid, width, { x: 1, y: 1 });
  coverDisconnected(grid, reached);
  assert.equal(
    grid.join(""),
    ["#####", "#.=.#", "###.#", "#~###", "#####"].join(""),
  );
});
