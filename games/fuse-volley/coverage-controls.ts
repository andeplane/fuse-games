import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { openPlayOptions } from "../../scripts/lib/main-menu.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";

export async function checkRoomControls(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("How to play").click();
  const guide = page.locator("dialog[open]");
  await guide.waitFor();
  assert.match(await guide.innerText(), /three times per return/i);
  await page.keyboard.press("Escape");
  await guide.waitFor({ state: "hidden" });
  await button("Sit here").first().click();
  await page
    .locator(".fui-slot-occupant")
    .nth(1)
    .getByText("Ada (you)", { exact: true })
    .waitFor();
  await button("Add AI").first().click();
  await page.locator(".fui-slot-occupant .fui-roster-name").nth(1).waitFor();
  await button("Room settings").click();
  const settings = page.locator("dialog[open]");
  await settings.locator('[data-scoring="classic"]').click();
  await settings
    .locator('[data-scoring="classic"][aria-pressed="true"]')
    .waitFor();
  await settings.locator('[data-level="2"]').click();
  await settings.locator('[data-level="2"][aria-pressed="true"]').waitFor();
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "hidden" });
  const tv = page.getByRole("checkbox", { name: /Shared TV/ });
  await tv.check();
  await button("OPEN TV SCREEN").waitFor();
  await tv.uncheck();
  await button("OPEN TV SCREEN").waitFor({ state: "hidden" });
}

async function steer(page: Page) {
  const pad = page.locator(".fv-touch .fv-rocker");
  const bounds = await pad.boundingBox();
  assert.ok(bounds);
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(bounds.x + bounds.width * 0.85, y);
  await page.mouse.down();
  try {
    await page.locator('.fv-touch .fv-rocker.held[data-way="right"]').waitFor();
    await page.mouse.move(bounds.x + bounds.width * 0.15, y);
    await page.locator('.fv-touch .fv-rocker.held[data-way="left"]').waitFor();
  } finally {
    await page.mouse.up();
  }
  assert.equal(await pad.getAttribute("data-way"), "");
}

export async function checkTouchInput(browser: Browser, url: string) {
  const page = await browser.newPage({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 844, height: 390 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const finish = await startGameCoverage(page, { gameId: "fuse-volley" });
  await page.goto(url);
  await openPlayOptions(page, "single");
  await page
    .locator('main[data-screen="play"][data-touch="true"] .fv-touch .fv-jump')
    .waitFor();
  await steer(page);
  const jump = page.locator(".fv-touch .fv-jump");
  await jump.hover();
  await page.mouse.down();
  try {
    await page.locator(".fv-touch .fv-jump.held").waitFor();
  } finally {
    await page.mouse.up();
  }
  assert.equal(await page.locator(".fv-touch .held").count(), 0);
  assert.deepEqual(errors, []);
  await finish();
}
