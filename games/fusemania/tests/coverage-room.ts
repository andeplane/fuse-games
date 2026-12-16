/** Host a session and verify the controls that remain local during a shared song. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  openPlayOptions,
  takeHostSeat,
} from "../../../scripts/lib/main-menu.js";

const base = process.env.ONLINE_URL ?? "http://localhost:8787/";
const lobby = 'main[data-screen="lobby"]';
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function hostSession(page: Page) {
  await page.goto(new URL("fusemania/?mute", base).href);
  await page.locator('.fui-main-menu[data-attract-state="running"]').waitFor();
  await openPlayOptions(page);
  await button(page, "Host room").click();
  await takeHostSeat(page, "Ada");
  await page.locator(".fui-roster-name", { hasText: "Ada" }).first().waitFor();
  await page
    .locator(".fui-room-open-slot .fui-slot-ai:visible")
    .first()
    .click();
  await page.locator(".fm-start:enabled").waitFor();
  await page.locator(".fui-room-configure").click();
  for (const choice of ["3 SONGS", "RANDOM", "HOST PICKS"]) {
    const option = page
      .locator("dialog[open]")
      .getByRole("button", { name: choice, exact: true });
    await option.click();
    await option.and(page.locator('[aria-pressed="true"]')).waitFor();
  }
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "hidden" });
}

async function chooseSong(page: Page) {
  const speed = button(page, "Scroll speed");
  await speed.click();
  const slow = page.locator(".fm-option-speed:visible").first();
  const label = await slow.textContent();
  assert.ok(label);
  await slow.click();
  assert.equal(await slow.getAttribute("aria-pressed"), "true");
  await speed.click();
  const song = await page.locator(lobby).getAttribute("data-song");
  assert.ok(song);
  const picked = page.locator('.fm-picker-chip[aria-pressed="true"]:visible');
  await picked.focus();
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((before) => {
    const title = document
      .querySelector('main[data-screen="lobby"]')
      ?.getAttribute("data-song");
    return !!title && title !== before;
  }, song);
  const next = await page.locator(lobby).getAttribute("data-song");
  assert.ok(next);
  await page.locator(".fm-start:enabled").click();
  const play = page.locator('main[data-screen="play"][data-stage="running"]');
  await play.waitFor();
  assert.equal(await play.getAttribute("data-song"), next);
  return label;
}

async function play(page: Page, slow: string) {
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("=");
  await page.keyboard.press("Escape");
  const speed = page.locator(".fm-pause-speed-value");
  await speed.waitFor();
  assert.notEqual(await speed.textContent(), "SPEED " + slow);
  await button(page, "Slower arrows").click();
  assert.equal(await speed.textContent(), "SPEED " + slow);
  await button(page, "SONG SELECT FOR EVERYONE").click();
  await page.locator(lobby).waitFor();
  await page.locator(".fm-start:enabled").waitFor();
  assert.ok(new URL(page.url()).searchParams.has("room"));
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
  const finish = await startGameCoverage(page, { gameId: "fusemania" });
  await hostSession(page);
  const speed = await chooseSong(page);
  await play(page, speed);
  assert.deepEqual(errors, []);
  await finish();
  console.log(
    "Fusemania room settings, keyboard song choice, speed and return to selection passed.",
  );
} finally {
  await browser.close();
}
