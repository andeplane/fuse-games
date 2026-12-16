import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchSelected } from "./lib/browser.js";
import { openRidersFixturePage } from "./lib/riders-fixture-page.js";
import { startViteServer } from "./lib/server.js";

// Isolated snapshots exercise actual rendered pixels without joining an occupied match.
const server = await startViteServer({ allowLinkedDependencies: true });
const browserName = process.env.BROWSER ?? "chrome";
const browser = await launchSelected("chrome");
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await mkdir("artifacts", { recursive: true });
  await openRidersFixturePage(page, server.url);
  for (const mode of ["webgl", "phaser-canvas"] as const) {
    const results = await page.evaluate(async (mode) => {
      const { checkReload } = (await import(
        String("/scripts/lib/riders/reload.ts")
      )) as typeof import("./lib/riders/reload.js");
      return checkReload(mode);
    }, mode);
    await page.screenshot({
      path: `artifacts/reload-ring-${mode}-${browserName}.png`,
    });
    await page.screenshot({
      path: `artifacts/reload-ring-detail-${mode}-${browserName}.png`,
      clip: { x: 195, y: 405, width: 1210, height: 90 },
    });
    await page.evaluate(() => {
      (Reflect.get(window, "disposeReloadCheck") as () => void)();
    });
    console.log(JSON.stringify({ mode, results }));
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.stop();
}
