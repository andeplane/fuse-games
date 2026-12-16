import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchSelected } from "./lib/browser.js";
import { openRidersFixturePage } from "./lib/riders-fixture-page.js";
import { startViteServer } from "./lib/server.js";

// Isolated presentation fixtures: no room, input injection or occupied match.
const server = await startViteServer({ allowLinkedDependencies: true });
const name = process.env.BROWSER ?? "chrome";
const browser = await launchSelected("chrome");
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await mkdir("artifacts", { recursive: true });
  await openRidersFixturePage(page, server.url);
  for (const mode of ["webgl", "canvas"] as const) {
    const results = await page.evaluate(async (mode) => {
      const { checkGun } = (await import(
        String("/scripts/lib/riders/gun.ts")
      )) as typeof import("./lib/riders/gun.js");
      return checkGun(mode);
    }, mode);
    await page.screenshot({ path: `artifacts/gun-${mode}-${name}.png` });
    await page.screenshot({
      path: `artifacts/gun-detail-${mode}-${name}.png`,
      clip: { x: 265, y: 400, width: 980, height: 100 },
    });
    await page.evaluate(() =>
      (Reflect.get(window, "disposeGun") as () => void)(),
    );
    console.log(JSON.stringify(results));
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.stop();
}
