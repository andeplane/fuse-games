import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchSelected } from "./lib/browser.js";
import { openRidersFixturePage } from "./lib/riders-fixture-page.js";
import { ridersPageUrl } from "./lib/riders-url.js";
import { startViteServer } from "./lib/server.js";

// Isolated renderer fixtures plus ordinary offline solo play; never touches an occupied room.
const server = await startViteServer();
const browserName = process.env.BROWSER ?? "chrome";
const browser = await launchSelected("chrome");
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
try {
  await mkdir("artifacts", { recursive: true });
  await openRidersFixturePage(page, server.url);
  const reports = [];
  for (const mode of ["webgl", "phaser-canvas"] as const) {
    const report = await page.evaluate(async (mode) => {
      const { checkBlast } = (await import(
        String("/scripts/lib/riders/blast.ts")
      )) as typeof import("./lib/riders/blast.js");
      return checkBlast(mode);
    }, mode);
    for (const result of report.results) {
      const [pop, bloom, breaking, clear] = result.brightPixels;
      assert.ok(
        bloom! > pop! * 2,
        `${mode}/${result.theme}: bloom must visibly expand`,
      );
      assert.ok(
        breaking! < bloom! && clear! < breaking!,
        `${mode}/${result.theme}: circles must visibly contract`,
      );
    }
    reports.push(report);
    await page.screenshot({
      path: `artifacts/blast-${mode}-${browserName}.png`,
    });
    await page.evaluate(() => {
      (Reflect.get(window, "disposeBlastCheck") as () => void)();
    });
  }
  async function checkSolo() {
    await page.goto(`${ridersPageUrl(server.url)}?solo=1&benchmark=1&mute`);
    await page.evaluate(() =>
      window.addEventListener("fuse-benchmark", (event) => {
        const sample = (
          event as CustomEvent<{ kind: string; event?: { type: string } }>
        ).detail;
        if (sample.kind === "event" && sample.event?.type === "explosion")
          document.body.dataset.blastObserved = "true";
      }),
    );
    await page.locator('canvas[data-renderer="phaser-webgl"]').waitFor();
    await page.waitForFunction(
      () => document.body.dataset.blastObserved === "true",
      undefined,
      { timeout: 30000 },
    );
    await page.screenshot({ path: `artifacts/blast-solo-${browserName}.png` });
  }
  await checkSolo();

  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({ reports, soloExplosionObserved: true, errors }, null, 2),
  );
} finally {
  await browser.close();
  await server.stop();
}
