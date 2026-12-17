/** Run in the release browser harness against Vite's game page and a local room service. */
import assert from "node:assert/strict";
import {
  adjustPreferences,
  useStick,
  verifyTelemetry,
} from "./coverage-controls.js";
import {
  guide,
  configure,
  requestSwap,
  returnToLobby,
  watchThenJoin,
} from "./coverage-room.js";
import type { Browser, Page } from "playwright";
import {
  launchBrowser,
  newSmokePage,
  resizeSmokeViewport,
} from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  openPlayOptions,
  takeHostSeat,
} from "../../../scripts/lib/main-menu.js";

const base = process.env.ONLINE_URL;
assert.ok(
  base && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(base),
  "Set ONLINE_URL to the local Vite server",
);
const game = base + "killer-fuse/?mute&debug";
const errors: string[] = [];

const devices = {
  desktop: { viewport: { width: 1366, height: 768 }, hasTouch: false },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true },
};
const actionTimeoutMs = 30_000;
const jumpHoldMs = 180;

async function player(
  browser: Browser,
  device: keyof typeof devices = "desktop",
) {
  const page = await newSmokePage(browser, devices[device], actionTimeoutMs);
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId: "killer-fuse" });
  return { page, finish };
}

const artworkProbe = { sampleEvery: 17, minColors: 31 };

// Wait for a running arena with actual artwork, past blank canvas initialization.
async function checkArena(page: Page) {
  await page.locator("[data-stage=running] .kf-arena canvas").first().waitFor();
  await page.waitForFunction(({ sampleEvery, minColors }) => {
    const canvas =
      document.querySelector<HTMLCanvasElement>(".kf-arena canvas");
    const ctx = canvas?.getContext("2d");
    if (!ctx || !canvas?.width || !canvas.height) return false;
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set<string>();
    const stride = sampleEvery * Uint32Array.BYTES_PER_ELEMENT;
    for (let i = 0; i < pixels.length; i += stride) {
      // Compare RGB only. Variations in alpha alone don't demonstrate that the art loaded.
      colors.add(
        String.fromCharCode(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!),
      );
      if (colors.size >= minColors) return true;
    }
    return false;
  }, artworkProbe);
}

async function invalidRoom(page: Page) {
  await page.goto(game + "&room=xxx-invalid");
  assert.equal(
    await page.locator(".kf-error").innerText(),
    "Invalid room code",
  );
}

async function soloPlay(page: Page) {
  await page.goto(new URL("?debug", game).href);
  await adjustPreferences(page, false);
  await page
    .getByRole("button", { name: "How to play", exact: true })
    .first()
    .click();
  const guide = page.locator("dialog[open]").first();
  await guide.waitFor();
  await page.keyboard.press("Escape");
  await guide.waitFor({ state: "hidden" });
  await openPlayOptions(page, "single");
  await page
    .locator(".kf-room[data-stage=lobby][data-screen=lobby] .kf-start")
    .click();
  await checkArena(page);
  await adjustPreferences(page, true);
  await returnToLobby(page);
}

async function jumpLesson(page: Page) {
  await page.goto(game + "&solo=1&tutorial=berries");
  await checkArena(page);
  const prompt = page.locator(".kf-lesson-text");
  await prompt.filter({ hasText: "BERRIES 1/3" }).waitFor();
  await page.waitForFunction(() => {
    const api = window.__killerFuse;
    const frame = api?.frame();
    return (
      frame?.stage === "running" &&
      frame.logTick >= frame.startAt &&
      frame.seats.find((seat) => seat.id === api?.me())?.slot === 2 &&
      frame.world?.units[2]?.grounded
    );
  });
  // Only a player-initiated jump advances the lesson, not falling from a ledge.
  await page.keyboard.press("Space", { delay: jumpHoldMs });
  await prompt.filter({ hasText: "BERRIES 2/3" }).waitFor();
  assert.match(await prompt.innerText(), /berry pile/i);
}

async function hostRoom(page: Page) {
  await page.goto(game);
  await openPlayOptions(page);
  await page.getByRole("button", { name: "Host room", exact: true }).click();
  await page.waitForURL(/[?&]room=/);
  const code = new URL(page.url()).searchParams.get("room");
  assert.ok(code);
  await page.locator(".fui-room-code").filter({ hasText: code }).waitFor();
  await takeHostSeat(page, "Host");
  await guide(page);
  return code;
}

async function sharedPlay(host: Page, guest: Page) {
  const code = await hostRoom(host);
  await guest.goto(game + "&probe&room=" + encodeURIComponent(code));
  await watchThenJoin(host, guest);
  for (const page of [host, guest]) {
    await page
      .locator(".fui-roster-name")
      .filter({ hasText: "Guest" })
      .first()
      .waitFor();
  }
  await configure(host, guest);
  await requestSwap(host, guest);
  await host.locator(".kf-start").click();
  await Promise.all([checkArena(host), checkArena(guest)]);
  await guest.locator(".kf-flap").tap();
  await verifyTelemetry(guest);
  await useStick(guest);
  await host.keyboard.press("x");
  await resizeSmokeViewport(guest, { width: 844, height: 390 });
  await checkArena(guest);
  const match = await host.evaluate(
    () => window.__killerFuse?.frame()?.matchId,
  );
  assert.ok(match);
  assert.equal(
    await guest.evaluate(() => window.__killerFuse?.frame()?.matchId),
    match,
  );
}

async function exerciseSolo(browser: Browser) {
  const solo = await player(browser);
  await invalidRoom(solo.page);
  await solo.finish();
  const finishPlay = await startGameCoverage(solo.page, {
    gameId: "killer-fuse",
  });
  await soloPlay(solo.page);
  await finishPlay();
  const finishLesson = await startGameCoverage(solo.page, {
    gameId: "killer-fuse",
  });
  await jumpLesson(solo.page);
  await finishLesson();
  await solo.page.close();
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  await exerciseSolo(browser);
  const host = await player(browser);
  const guest = await player(browser, "phone");
  await sharedPlay(host.page, guest.page);
  await host.finish();
  await guest.finish();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
