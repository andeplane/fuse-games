/**
 * Check the Fuse Riders landing soundtrack across gestures, tab switches and a reload.
 * The top bar controls both channels. Player options can mute just the music.
 * Inspect the actual media element to distinguish a playing track from a downloaded one.
 *
 * Run with LANDING_URL=http://127.0.0.1:5173/ pnpm exec tsx scripts/landing-music-smoke.ts
 */
import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

import { closeTopMenu, openTopMenu } from "./lib/top-menu.js";
import { ridersPageUrl } from "./lib/riders-url.js";
const url = ridersPageUrl(process.env.LANDING_URL ?? "http://127.0.0.1:5173/");
const KEY = "fuse-riders-audio";
// CHROMIUM_PATH lets a sandbox with a mismatched Playwright download point at its own build.
const binary = process.env.CHROMIUM_PATH
  ? { executablePath: process.env.CHROMIUM_PATH }
  : { channel: "chrome" };
// Exercise the first real gesture and keep the worker's speakers silent.
const browser = await chromium.launch({
  headless: true,
  ...binary,
  ignoreDefaultArgs: ["--autoplay-policy=no-user-gesture-required"],
  args: ["--autoplay-policy=user-gesture-required", "--mute-audio"],
});
const errors: string[] = [];

/** The one <audio> element the page owns, or undefined before music has been asked for. */
const track = (page: Page) =>
  page.evaluate(() => {
    const element =
      document.querySelector<HTMLAudioElement>("audio.game-music") ?? undefined;
    return (
      element && {
        src: new URL(element.src, location.href).pathname,
        paused: element.paused,
        volume: element.volume,
        time: element.currentTime,
      }
    );
  });

const settle = (page: Page) => page.waitForTimeout(700);
const master = (page: Page) => page.locator(".landing-top .fui-top-bar-sound");
const stored = async (page: Page) =>
  JSON.parse(
    (await page.evaluate((key) => localStorage.getItem(key), KEY)) ?? "null",
  );

async function checkMaster(page: Page, enabled: boolean) {
  const button = master(page);
  assert.equal(
    await button.textContent(),
    enabled ? "🔊 Sound on" : "🔇 Sound off",
  );
  assert.equal(
    await button.getAttribute("aria-label"),
    enabled ? "Sound on" : "Sound off",
  );
  assert.equal(await button.getAttribute("aria-pressed"), String(enabled));
}

async function openAudio(page: Page) {
  await openTopMenu(page);
  await page
    .getByRole("button", { name: "Player options", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Player options",
    exact: true,
  });
  const music = dialog.getByRole("button", { name: "Mute music", exact: true });
  const effects = dialog.getByRole("button", {
    name: "Mute effects",
    exact: true,
  });
  await music.waitFor();
  return {
    music,
    async check(muted: { music: boolean; effects: boolean }) {
      assert.equal(
        await music.getAttribute("aria-pressed"),
        String(muted.music),
      );
      assert.equal(
        await effects.getAttribute("aria-pressed"),
        String(muted.effects),
      );
    },
    async close() {
      await dialog.getByRole("button", { name: "Back", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await closeTopMenu(page);
    },
  };
}

async function startMusic(page: Page) {
  await page.goto(url);
  await master(page).waitFor();
  await settle(page);
  await checkMaster(page, true);
  assert.equal(
    await stored(page),
    null,
    "nothing is stored before the visitor chooses",
  );
  // Riders starts its radio paused. An ordinary landing gesture must not start music.
  await page.mouse.click(720, 700);
  await settle(page);
  await checkMaster(page, true);
  assert.equal(await track(page), undefined, "the radio waits for Play");
  await openTopMenu(page);
  await page.getByRole("button", { name: "Radio", exact: true }).click();
  const radio = page.getByRole("dialog", { name: "Radio", exact: true });
  await radio.getByRole("button", { name: "Play", exact: true }).click();
  await radio.getByRole("button", { name: "Pause", exact: true }).waitFor();
  await radio.getByRole("button", { name: "Back", exact: true }).click();
  await closeTopMenu(page);
  await page.waitForFunction(() => {
    const audio = document.querySelector<HTMLAudioElement>("audio.game-music");
    return audio && !audio.paused && audio.currentTime > 0;
  });
  const playing = await track(page);
  assert.ok(playing, "the landing page owns a music element");
  assert.ok(/^\/music\/.+\.m4a$/.test(playing.src), playing.src);
  assert.equal(
    playing.paused,
    false,
    "music plays on the landing page, with no room and no match",
  );
  assert.ok(
    playing.volume > 0 && playing.volume <= 1,
    `music has a real volume, got ${playing.volume}`,
  );
}

async function checkTopBar(page: Page) {
  // The toggle sits in the landing top bar, on the same side as the room header's SETTINGS button.
  const bar = (await page.locator(".landing-top").boundingBox())!;
  const button = (await master(page).boundingBox())!;
  assert.ok(
    button.y >= bar.y - 1 && button.y + button.height <= bar.y + bar.height + 1,
    "the toggle sits inside the top bar",
  );
  assert.ok(
    button.x > bar.x + bar.width / 2,
    "the toggle sits on the right, like the room header SETTINGS button",
  );
  assert.ok(
    button.height >= 40,
    `the toggle is a real touch target, got ${button.height}px`,
  );
  await checkMaster(page, true);
  await page.screenshot({ path: "artifacts/landing-music.png" });
}

async function checkVisibility(page: Page) {
  // Alt-tabbing away and back must not restart the track: it keeps playing and keeps its position.
  const before = (await track(page))!;
  // String form on purpose: tsx compiles a closure with esbuild helpers the page does not have.
  const setHidden = (hidden: boolean) =>
    page.evaluate(
      `Object.defineProperty(document,'hidden',{configurable:true,get:function(){return ${hidden}}});` +
        `document.dispatchEvent(new Event('visibilitychange'))`,
    );
  await setHidden(true);
  await settle(page);
  await setHidden(false);
  await settle(page);
  const after = (await track(page))!;
  assert.equal(after.paused, false, "alt-tabbing back leaves music playing");
  assert.equal(after.src, before.src, "alt-tabbing does not change the track");
  assert.ok(
    after.time >= before.time,
    `alt-tabbing never rewinds the track: ${before.time} -> ${after.time}`,
  );
}

async function checkMusic(page: Page) {
  const audio = await openAudio(page);
  await audio.check({ music: false, effects: false });
  await audio.music.click();
  await settle(page);
  await audio.check({ music: true, effects: false });
  await checkMaster(page, true);
  const off = (await track(page))!;
  assert.equal(off.volume, 0, "music off silences the element");
  assert.equal(off.paused, true, "music off stops streaming");
  assert.deepEqual((await stored(page)).muted, { music: true, effects: false });
  await audio.music.click();
  await settle(page);
  await audio.check({ music: false, effects: false });
  const back = (await track(page))!;
  assert.ok(back.volume > 0, "music on restores the volume");
  assert.equal(back.paused, false, "music on resumes playing");
  assert.equal(back.src, off.src, "toggling never swaps the track");
  assert.ok(
    back.time >= off.time,
    `toggling never rewinds the track: ${off.time} -> ${back.time}`,
  );
  await audio.close();
}

async function checkAllChannels(page: Page) {
  await checkMaster(page, true);
  await master(page).click();
  await settle(page);
  await checkMaster(page, false);
  assert.deepEqual((await stored(page)).muted, { music: true, effects: true });
  assert.equal((await track(page))!.paused, true, "sound off stops streaming");
  const off = await openAudio(page);
  await off.check({ music: true, effects: true });
  await off.close();
  await master(page).click();
  await settle(page);
  await checkMaster(page, true);
  assert.deepEqual((await stored(page)).muted, {
    music: false,
    effects: false,
  });
  assert.equal((await track(page))!.paused, false, "sound on resumes playing");
}

async function checkReload(page: Page) {
  const audio = await openAudio(page);
  await audio.check({ music: false, effects: false });
  await audio.music.click();
  await settle(page);
  await audio.check({ music: true, effects: false });
  await audio.close();
  const muted: string[] = [];
  page.on("request", (request) => {
    if (/\/music\/.*\.m4a$/.test(request.url()))
      muted.push(new URL(request.url()).pathname);
  });
  await page.reload();
  await master(page).waitFor();
  await settle(page);
  await checkMaster(page, true);
  assert.deepEqual((await stored(page)).muted, { music: true, effects: false });
  await page.mouse.click(720, 700);
  await settle(page);
  const restored = await openAudio(page);
  await restored.check({ music: true, effects: false });
  await restored.close();
  // A page loaded with music off downloads no music at all rather than streaming it silently.
  assert.deepEqual(
    muted,
    [],
    `a muted page fetches no track, got ${JSON.stringify(muted)}`,
  );
}

try {
  await mkdir("artifacts", { recursive: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
  await startMusic(page);
  await checkTopBar(page);
  await checkVisibility(page);
  await checkMusic(page);
  await checkAllChannels(page);
  await checkReload(page);
  assert.deepEqual(errors, [], `no page errors: ${errors.join("\n")}`);
  console.log("landing music smoke passed");
} finally {
  await browser.close();
}
