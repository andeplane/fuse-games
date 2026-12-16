import assert from "node:assert/strict";
import type { Page } from "playwright";

/**
 * Slow or missing art must still show the playable bike and the level cues.
 * Use a separate canvas in the real game page, passing no sprites explicitly
 * so the check is independent of which network images Chrome has cached.
 */
export async function checkDrawing(page: Page) {
  const result = await page.evaluate(async (root) => {
    const { createWorld, toView }: typeof import("../src/engine/index.js") =
      await import(root + "engine/index.ts");
    const {
      GRAVITY_LEFT,
      GRAVITY_RIGHT,
      GRAVITY_UP,
      GRAVITY_DOWN,
    }: typeof import("../src/engine/view-kit.js") = await import(
      root + "engine/view-kit.ts"
    );
    const { drawBike }: typeof import("../src/render/bike.js") = await import(
      root + "render/bike.ts"
    );
    const {
      drawApple,
      drawFlower,
      drawKiller,
    }: typeof import("../src/render/objects.js") = await import(
      root + "render/objects.ts"
    );
    const bike = toView(createWorld(["Ada"], 0, 0)).riders[0]!.bike;
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 512;
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    // Use world coordinates, y upward, as in play. Both wheel centres and
    // the rider's head should be opaque at the points used for collisions.
    g.setTransform(100, 0, 0, -100, 256 - 100 * bike.x, 256 + 100 * bike.y);
    const camera = g.getTransform();
    drawBike(g, bike, { color: "#35dfff" });
    const rider = [bike.left, bike.right, bike.head].map((point) => {
      const p = camera.transformPoint(point);
      return g.getImageData(p.x, p.y, 1, 1).data[3];
    });
    const bikeCamera = g.getTransform().toString() === camera.toString();
    // Keep the same origin and scale between cues. A missing restore leaks
    // rotation or opacity into the next object drawn on the level.
    g.setTransform(100, 0, 0, -100, 256, 256);
    const levelCamera = g.getTransform().toString();
    const arrows = new Set<string>();
    for (const gravity of [
      GRAVITY_LEFT,
      GRAVITY_RIGHT,
      GRAVITY_UP,
      GRAVITY_DOWN,
    ]) {
      g.clearRect(-2, -2, 4, 4);
      drawApple(g, 0, 0, 0, gravity);
      arrows.add(canvas.toDataURL());
    }
    const flower = [];
    for (const ready of [false, true]) {
      g.clearRect(-2, -2, 4, 4);
      drawFlower(g, 0, 0, 0, ready);
      flower.push(g.getImageData(256, 256, 1, 1).data[3]!);
    }
    g.clearRect(-2, -2, 4, 4);
    drawKiller(g, 0, 0, 0);
    return {
      rider,
      bikeCamera,
      arrows: arrows.size,
      flower,
      killer: g.getImageData(256, 256, 1, 1).data[3],
      levelCamera: g.getTransform().toString() === levelCamera,
      opacity: g.globalAlpha,
    };
  }, new URL("src/", page.url()).href);
  assert.deepEqual(result.rider, [255, 255, 255]);
  assert.equal(result.bikeCamera, true);
  assert.equal(
    result.arrows,
    4,
    "gravity cues point in four distinct directions",
  );
  const [locked, ready] = result.flower;
  assert.ok(
    locked! > 0 && locked! < ready!,
    "locked finish is visible but dimmer",
  );
  assert.equal(ready, 255);
  assert.equal(result.killer, 255);
  assert.equal(result.levelCamera, true);
  assert.equal(result.opacity, 1);
}
