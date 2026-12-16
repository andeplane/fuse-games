/** Exercise preview playback, keyboard sorting, random selection and the handoff to a local solo song. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import { lapWav } from "../src/app/click-track.js";
import { keys } from "../src/app/session.js";

const gameId = "fusemania";
const song = "arcade-adventure";
const key = keys(gameId);
const base = process.env.ONLINE_URL ?? "http://localhost:8787/";
const selected = new URL("fusemania/?song=" + song + "&chart=0", base);
const clip = Buffer.from(lapWav(120, 8));

// Serve a click track in place of the remote preview. Keep the browser's real decoder,
// element, playback graph and object URL lifetime. The full song is bundled locally.
async function observeAudio(page: Page) {
  await page.route(
    "https://storage.googleapis.com/**/fusemania/previews/**",
    (route) =>
      route.fulfill({
        body: clip,
        contentType: "audio/wav",
        headers: { "access-control-allow-origin": "*" },
      }),
  );
  await page.addInitScript(() => {
    const released: string[] = [];
    const revoke = URL.revokeObjectURL;
    URL.revokeObjectURL = (url) => {
      released.push(url);
      revoke.call(URL, url);
    };
    const connect = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (element) {
      const source = connect.call(this, element);
      Object.assign(window, { preview: { element, released } });
      return source;
    };
  });
}

async function sortSongs(page: Page) {
  const sort = page.locator(".fm-picker-sort:visible");
  const before = await sort.getAttribute("aria-label");
  await sort.focus();
  await page.keyboard.press("Enter");
  const options = page.locator(".fm-sort-dialog[open]");
  await options.waitFor();
  await page.keyboard.press("ArrowRight");
  assert.equal(
    await options
      .locator(".fm-sort-direction")
      .last()
      .getAttribute("aria-pressed"),
    "true",
  );
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await options.waitFor({ state: "hidden" });
  await page.locator(".fm-picker-sort:focus").waitFor();
  assert.notEqual(await sort.getAttribute("aria-label"), before);
  assert.equal(new URL(page.url()).searchParams.get("song"), song);
}

async function preview(page: Page) {
  await page.goto(selected.href);
  await sortSongs(page);
  await page.waitForFunction("window.preview?.element.currentTime > 0");
  const url = await page.evaluate<string>("window.preview.element.src");
  assert.match(url, /^blob:/);
  const chip = page.locator('.fm-picker-chip[aria-pressed="true"]:visible');
  await chip.focus();
  await page.keyboard.press("ArrowDown");
  await page.waitForURL((url) => url.searchParams.get("chart") === "1");
  assert.equal(
    await page.evaluate((name) => localStorage.getItem(name), key.chart),
    "1",
  );
  assert.equal(await page.evaluate("window.preview.element.src"), url);
  await page.getByRole("button", { name: "RANDOM SONG", exact: true }).click();
  const next = new URL(page.url()).searchParams.get("song");
  assert.ok(next && next !== song);
  assert.equal(
    await page.evaluate((name) => localStorage.getItem(name), key.song),
    next,
  );
  const released = await page.evaluate<string[]>("window.preview.released");
  assert.ok(
    released.includes(url),
    "switching songs releases the previous preview",
  );
}

async function startSong(page: Page) {
  await page.goto(selected.href);
  const response = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/music/arcade-adventure.m4a",
  );
  await page.locator(".fm-solo-play:visible").click();
  assert.ok((await response).ok());
  const play = page.locator('main[data-screen="play"][data-stage="running"]');
  await play.waitFor();
  assert.equal(await play.getAttribute("data-song"), song);
  assert.equal(
    await page.evaluate((name) => localStorage.getItem(name), key.song),
    song,
  );
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const page = await newSmokePage(
    browser,
    { viewport: { width: 1440, height: 900 } },
    30000,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await observeAudio(page);
  for (const check of [preview, startSong]) {
    const finish = await startGameCoverage(page, { gameId });
    await check(page);
    assert.deepEqual(errors, []);
    await finish();
  }
  console.log(
    "Fusemania preview playback, sort keys, selection and local solo loading passed.",
  );
} finally {
  await browser.close();
}
