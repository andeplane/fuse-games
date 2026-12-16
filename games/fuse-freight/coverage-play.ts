/** Exercise Freight through a phone-sized solo run, then reconnect a driver in a two-page room. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";

const site = process.env.ONLINE_URL;
assert.ok(
  site && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(site),
  "Run with the local coverage harness",
);
const home = new URL("fuse-freight/?mute&autopilot", site);
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 390, height: 844 };

const SOLO_DRIVERS = 4;
// Sample one red byte per 131 RGBA pixels. A blank depot must not pass on a running clock alone.
const RGBA_BYTES = 4;
const SAMPLE_EVERY_PIXELS = 131;
const MIN_RED_LEVELS = 30;

async function observe(page: Page, errors: string[]) {
  page.on("pageerror", (error) => errors.push(error.message));
  return startGameCoverage(page, { gameId: "fuse-freight" });
}

async function driving(page: Page, count: number) {
  await page.locator('main[data-phase="play"]').waitFor();
  await page.locator(".ff-card.you").waitFor();
  assert.equal(await page.locator(".ff-card").count(), count);
}

async function solo(page: Page) {
  await page.goto(home.href);
  await openPlayOptions(page, "single");
  await driving(page, SOLO_DRIVERS);
  const clock = page.locator(".ff-clock b");
  const started = await clock.textContent();
  assert.ok(started);
  await page.waitForFunction(
    (before) => document.querySelector(".ff-clock b")?.textContent !== before,
    started,
  );
  const tones = await page
    .locator("canvas.ff-canvas")
    .evaluate((canvas: HTMLCanvasElement, stride: number) => {
      const ctx = canvas.getContext("2d")!;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const reds = new Set<number>();
      for (let i = 0; i < data.length; i += stride) reds.add(data[i]!);
      return reds.size;
    }, RGBA_BYTES * SAMPLE_EVERY_PIXELS);
  assert.ok(tones > MIN_RED_LEVELS, "the depot and trains are painted");
}

async function reconnect(host: Page, guest: Page) {
  await host.goto(home.href);
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=[A-Z0-9]+/);
  await takeHostSeat(host, "Ada");
  await guest.goto(host.url());
  await takeHostSeat(guest, "Bo");
  await host.getByRole("button", { name: /START THE TRAINS/i }).click();
  await driving(host, 2);
  await driving(guest, 2);
  await guest.reload();
  await driving(guest, 2);
  const drivers = async (page: Page) =>
    (await page.locator(".ff-card-name").allTextContents()).sort();
  const roster = await drivers(host);
  assert.equal(roster.length, 2);
  assert.deepEqual(await drivers(guest), roster, "same drivers after reload");
}

const browser = await launchSelected("chrome", { headless: true });
try {
  const errors: string[] = [];
  await runSolo(errors);
  await runRoom(errors);
} finally {
  await browser.close();
}

async function runSolo(errors: string[]) {
  const phone = await browser.newPage({ viewport: PHONE, hasTouch: true });
  const capturePhone = await observe(phone, errors);
  await solo(phone);
  await capturePhone();
  await phone.close();
  assert.deepEqual(errors, []);
}

async function runRoom(errors: string[]) {
  const host = await browser.newPage({ viewport: DESKTOP });
  const guest = await browser.newPage({ viewport: DESKTOP });
  const captureHost = await observe(host, errors);
  const captureGuest = await observe(guest, errors);
  await reconnect(host, guest);
  assert.deepEqual(errors, []);
  await captureHost();
  await captureGuest();
}
