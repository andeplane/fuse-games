/** A solo run on a landscape phone through the same player-facing menu and hero picker. */
import assert from "node:assert/strict";
import { checkSharedTv } from "./coverage-room.mjs";
import { launchSelected } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions } from "../../../scripts/lib/main-menu.js";

const base = process.env.ONLINE_URL;
assert.match(base ?? "", /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/);

async function startRun(page) {
  // The game's lead probe publishes the last painted hero position.
  await page.goto(new URL("fuse-axe/?mute&probe", base).href);
  await openPlayOptions(page, "single");
  await page.locator('main[data-screen="lobby"]').waitFor();
  await page.getByRole("button", { name: "Match settings" }).click();
  const settings = page.getByRole("dialog", { name: "Match settings" });
  await settings.getByRole("button", { name: "RHEA", exact: true }).click();
  await page.locator('main[data-hero="rhea"]').waitFor();
  await settings.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "START", exact: true }).click();
  const room = page.locator('main[data-stage="running"][data-screen="play"]');
  await room.waitFor();
  assert.equal(await room.getAttribute("data-audio"), "muted");
  await page.waitForFunction(() => Number.isFinite(window.__leadProbe?.x));
}

async function walk(page) {
  const pad = page.locator(".fa-dpad:visible");
  await pad.waitFor();
  const box = await pad.boundingBox();
  assert.ok(box);
  const before = await page.evaluate(() => window.__leadProbe.x);
  const touch = await page.context().newCDPSession(page);
  try {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: box.x + box.width * 0.9, y: box.y + box.height / 2 }],
    });
    await page.locator('.fa-dpad[data-dir="right"]').waitFor();
    await page.waitForFunction((x) => window.__leadProbe.x > x, before);
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await page.locator('.fa-dpad[data-dir=""]').waitFor();
  } finally {
    await touch.detach();
  }
}

const browser = await launchSelected("chrome", { headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId: "fuse-axe" });
  await startRun(page);
  await walk(page);
  const x = await page.evaluate(() => window.__leadProbe.x);
  await page.keyboard.down("ArrowLeft");
  await page.waitForFunction((previous) => window.__leadProbe.x < previous, x);
  await page.keyboard.up("ArrowLeft");
  assert.deepEqual(errors, []);
  await finish();
  console.log(
    "Fuse Axe: chose Rhea, walked with the pad, released and used the keyboard",
  );
  await page.close();
  await checkSharedTv(browser, base);
} finally {
  await browser.close();
}
