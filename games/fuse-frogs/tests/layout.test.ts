import test from "node:test";
import assert from "node:assert/strict";
import {
  GAP,
  MAX_R,
  MIN_R,
  TARGET_R,
  hitFrog,
  layoutBoard,
} from "../src/render/layout.js";

/** Play boxes (CSS px) the layout must serve: phones portrait and landscape, iPads both ways, desktop. */
const BOXES: [string, number, number][] = [
  ["phone portrait", 330, 420],
  ["phone portrait tall", 375, 550],
  ["phone portrait 360x560", 360, 560],
  ["phone landscape", 600, 260],
  ["phone landscape 640x300", 640, 300],
  ["iPad landscape", 1100, 640],
  ["iPad landscape 1180x820", 1180, 820],
  ["iPad portrait", 780, 1000],
  ["iPad portrait 820x1180", 820, 1180],
  ["desktop", 1400, 760],
  ["desktop 1440x900", 1440, 900],
];
const SEEDS = [0, 1, 7, 0x5eed, 0xdeadbeef];

test("every shape and count fits every box: tap-sized, inside, never overlapping", () => {
  for (const [name, width, height] of BOXES) {
    for (let shape = 0; shape < 4; shape += 1) {
      for (let count = 4; count <= 12; count += 1) {
        for (const layoutSeed of SEEDS) {
          const where = `${name} shape ${shape} count ${count} seed ${layoutSeed}`;
          const layout = layoutBoard({
            count,
            shape,
            layoutSeed,
            width,
            height,
          });
          assert.equal(layout.frogs.length, count, where);
          assert.ok(
            layout.hitR * 2 >= 2 * MIN_R,
            `${where}: tap circle ${layout.hitR * 2}`,
          );
          assert.ok(
            layout.hitR >= TARGET_R,
            `${where}: below the target radius (${layout.hitR})`,
          );
          assert.ok(layout.hitR <= MAX_R, where);
          for (const frog of layout.frogs) {
            assert.ok(
              frog.r <= layout.hitR,
              `${where}: drawn frog outside its tap circle`,
            );
            assert.ok(
              frog.x - layout.hitR >= 0 && frog.x + layout.hitR <= width,
              `${where}: x ${frog.x}`,
            );
            assert.ok(
              frog.y - layout.hitR >= 0 && frog.y + layout.hitR <= height,
              `${where}: y ${frog.y}`,
            );
          }
          for (let a = 0; a < count; a += 1) {
            for (let b = a + 1; b < count; b += 1) {
              const fa = layout.frogs[a]!;
              const fb = layout.frogs[b]!;
              const distance = Math.hypot(fa.x - fb.x, fa.y - fb.y);
              assert.ok(
                distance >= 2 * layout.hitR + GAP - 1e-6,
                `${where}: frogs ${a},${b} ${distance}`,
              );
            }
          }
        }
      }
    }
  }
});

test("the layout is centred in its box", () => {
  for (const [name, width, height] of BOXES) {
    for (let shape = 0; shape < 4; shape += 1) {
      const layout = layoutBoard({
        count: 9,
        shape,
        layoutSeed: 3,
        width,
        height,
      });
      const xs = layout.frogs.map((frog) => frog.x);
      const ys = layout.frogs.map((frog) => frog.y);
      const slack = layout.hitR; // jitter and the arc's lopsided rows
      assert.ok(
        Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - width / 2) <= slack,
        `${name} ${shape} x`,
      );
      assert.ok(
        Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - height / 2) <= slack,
        `${name} ${shape} y`,
      );
    }
  }
});

test("roomy boxes keep a big frog capped, the four silhouettes differ", () => {
  const big = layoutBoard({
    count: 4,
    shape: 0,
    layoutSeed: 1,
    width: 1400,
    height: 760,
  });
  assert.equal(big.hitR, MAX_R);
  const shapes = [0, 1, 2, 3].map((shape) =>
    JSON.stringify(
      layoutBoard({ count: 8, shape, layoutSeed: 2, width: 1100, height: 640 })
        .frogs,
    ),
  );
  assert.equal(new Set(shapes).size, 4);
});

test("the same inputs give the same layout; the seed moves the jitter", () => {
  const a = layoutBoard({
    count: 10,
    shape: 2,
    layoutSeed: 42,
    width: 780,
    height: 1000,
  });
  const b = layoutBoard({
    count: 10,
    shape: 2,
    layoutSeed: 42,
    width: 780,
    height: 1000,
  });
  const c = layoutBoard({
    count: 10,
    shape: 2,
    layoutSeed: 43,
    width: 780,
    height: 1000,
  });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a.frogs, c.frogs);
});

test("a compact thumbnail fits a small box without the tap floor", () => {
  for (let count = 4; count <= 12; count += 1) {
    for (let shape = 0; shape < 4; shape += 1) {
      const layout = layoutBoard({
        count,
        shape,
        layoutSeed: 5,
        width: 120,
        height: 90,
        compact: true,
      });
      for (const frog of layout.frogs) {
        assert.ok(
          frog.x - frog.r >= 0 && frog.x + frog.r <= 120,
          `compact ${shape} ${count}`,
        );
        assert.ok(
          frog.y - frog.r >= 0 && frog.y + frog.r <= 90,
          `compact ${shape} ${count}`,
        );
      }
    }
  }
});

test("hit test: the nearest centre within hitR + gap/2, nothing in between or outside", () => {
  const layout = layoutBoard({
    count: 12,
    shape: 1,
    layoutSeed: 9,
    width: 330,
    height: 420,
  });
  layout.frogs.forEach((frog, i) => {
    assert.equal(hitFrog(layout, frog.x, frog.y), i);
    assert.equal(
      hitFrog(layout, frog.x + layout.hitR - 1, frog.y),
      i,
      "edge of the circle",
    );
    assert.equal(
      hitFrog(layout, frog.x, frog.y - layout.hitR - layout.gap / 2 + 0.5),
      i,
      "in the gap",
    );
  });
  assert.equal(hitFrog(layout, -50, -50), -1);
  // A point far from every frog in a roomy box misses.
  const roomy = layoutBoard({
    count: 4,
    shape: 0,
    layoutSeed: 1,
    width: 1400,
    height: 760,
  });
  assert.equal(hitFrog(roomy, 5, 5), -1);
  assert.equal(
    hitFrog(
      layoutBoard({
        count: 0,
        shape: 0,
        layoutSeed: 0,
        width: 100,
        height: 100,
      }),
      50,
      50,
    ),
    -1,
  );
});
