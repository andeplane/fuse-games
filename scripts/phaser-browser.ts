import assert from "node:assert/strict";
import { launchSelected } from "./lib/browser.js";
import { openRidersFixturePage } from "./lib/riders-fixture-page.js";
import { startViteServer } from "./lib/server.js";
import { smokeTimeout } from "./smoke-timeout.js";
const server = await startViteServer();
const browser = await launchSelected("chrome");
const page = await browser.newPage({
  viewport: { width: 1600, height: 1000 },
  deviceScaleFactor: Number(process.env.DPR ?? 2),
});
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
try {
  await openRidersFixturePage(page, server.url);
  const result = await page.evaluate(async (recoveryBudgetMs) => {
    const { checkPhaser } = (await import(
      String("/scripts/lib/riders/phaser.ts")
    )) as typeof import("./lib/riders/phaser.js");
    return checkPhaser(recoveryBudgetMs);
  }, smokeTimeout(15000));
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result, errors }, null, 2));
} finally {
  if (errors.length) console.error("Page errors:", errors);
  await browser.close();
  await server.stop();
}
