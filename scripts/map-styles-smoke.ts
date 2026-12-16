/** Reproducible map contact sheets on both Phaser backends and visual styles. */
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { launchBrowser } from "./lib/browser.js";
import { openRidersFixturePage } from "./lib/riders-fixture-page.js";
import { startViteServer } from "./lib/server.js";

const server = await startViteServer();
const browser = await launchBrowser("chrome");
try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openRidersFixturePage(page, server.url);
  const pictures = await page.evaluate(async () => {
    const { checkStyles } = (await import(
      String("/scripts/lib/riders/map-styles.ts")
    )) as typeof import("./lib/riders/map-styles.js");
    return checkStyles();
  });
  // Exercise the real loader-failure path: the collider must still be visibly solid.
  await page.route(
    "**/props/desert-industrial-v1/rock-small-faceted.png",
    (route) => route.abort(),
  );
  await page.evaluate(async () => {
    const { createPhaserArena } = (await import(
      String("/games/fuse-riders/src/render/phaser/arena.ts")
    )) as typeof import("../games/fuse-riders/src/render/phaser/arena.js");
    const { visualFixture } = (await import(
      String("/scripts/lib/benchmark-fixture.ts")
    )) as typeof import("./lib/benchmark-fixture.js");
    const { themes } = (await import(
      String("/games/fuse-riders/src/render/themes.ts")
    )) as typeof import("../games/fuse-riders/src/render/themes.js");
    for (const renderer of ["auto", "canvas"] as const) {
      const canvas = document.createElement("canvas");
      document.body.append(canvas);
      const arena = createPhaserArena(canvas, {
        renderer,
        resolution: "world",
      });
      await arena.ready;
      arena.render(
        {
          ...visualFixture(40),
          players: [],
          bombs: [],
          blasts: [],
          pickups: [],
          gravityFields: [],
          map: "desert",
          obstacles: [
            {
              id: 1,
              kind: "rock",
              x: 400,
              y: 400,
              halfWidth: 28,
              halfHeight: 28,
            },
          ],
        },
        1000,
        themes["neon-pixel"],
        "failed-texture",
      );
      const sample = document.createElement("canvas");
      sample.width = 1;
      sample.height = 1;
      const ctx = sample.getContext("2d")!;
      ctx.drawImage(canvas, 400, 400, 1, 1, 0, 0, 1, 1);
      const pixel = ctx.getImageData(0, 0, 1, 1).data;
      if (
        pixel[0] !== 157 ||
        pixel[1] !== 135 ||
        pixel[2] !== 109 ||
        pixel[3] !== 255
      )
        throw Error(
          `Missing texture must draw the solid collider on ${renderer}: ${[...pixel]}`,
        );
      arena.destroy();
      canvas.remove();
    }
  });
  assert.deepEqual(errors, []);
  await mkdir("artifacts", { recursive: true });
  for (const picture of pictures) {
    const encoded = picture.data.split(",")[1];
    assert.ok(encoded, "screenshot must contain base64 image data");
    await writeFile(
      `artifacts/${picture.name}.png`,
      Buffer.from(encoded, "base64"),
    );
  }
  console.log(
    "Map styles and missing-texture fallback passed on WebGL and Canvas in both themes; screenshots in artifacts/map-styles-*.png",
  );
} finally {
  await browser.close();
  await server.stop();
}
