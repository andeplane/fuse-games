import assert from "node:assert/strict";
import { ridersPageUrl } from "./lib/riders-url.js";
import { mkdir, writeFile } from "node:fs/promises";
import { launchSelected } from "./lib/browser.js";
import { startViteServer } from "./lib/server.js";

// Read actual marker pixels using supplied frame times in an isolated renderer.
// This checks presentation wiring, not real network latency or physical-phone performance.
const server = await startViteServer();
const browser = await launchSelected("chrome");
try {
  const page = await browser.newPage({
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 1,
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript("window.__name = value => value");
  await page.goto(`${ridersPageUrl(server.url)}?mute`);
  const results = await page.evaluate(async () => {
    const { checkAim } = (await import(
      String("/scripts/lib/riders/bomb-aim.ts")
    )) as typeof import("./lib/riders/bomb-aim.js");
    return checkAim();
  });
  assert.deepEqual(errors, []);
  await mkdir("artifacts", { recursive: true });
  for (const picture of results.pictures)
    await writeFile(
      `artifacts/${picture.name}-${process.env.BROWSER ?? "chrome"}.png`,
      Buffer.from(picture.data.split(",")[1]!, "base64"),
    );
  console.log(
    JSON.stringify(
      {
        browser: process.env.BROWSER ?? "chrome",
        results: results.results,
        errors,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
  await server.stop();
}
