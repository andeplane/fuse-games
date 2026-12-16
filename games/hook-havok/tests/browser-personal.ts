import assert from "node:assert/strict";
import type { Page } from "playwright";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import { openTopMenu } from "../../../scripts/lib/top-menu.js";

async function expectBomb(page: Page, held: boolean) {
  await page
    .locator(`#scene[data-input-bomb="${held}"][data-input-cancelled="false"]`)
    .waitFor();
}

// This observes the accepted input log. The existing charge check also requires the
// simulation to render and advance the local keeper's persistent throw tally.
export async function verifyInputLog(page: Page) {
  await page.keyboard.down("k");
  try {
    await expectBomb(page, true);
  } finally {
    await page.keyboard.up("k");
  }
  await expectBomb(page, false);
  await page.locator("#scene").hover();
  await page.mouse.down({ button: "right" });
  try {
    await expectBomb(page, true);
  } finally {
    await page.mouse.up({ button: "right" });
  }
  await expectBomb(page, false);
}

async function openPreferences(page: Page, url: string) {
  await page.goto(url);
  await page.locator('#status[data-state="ready"]').waitFor();
  await openTopMenu(page);
  await page
    .getByRole("button", { name: "Player options", exact: true })
    .click();
  return page.locator(".fui-top-bar-menu[open]");
}

export async function verifyPlayerOptions(page: Page, origin: string) {
  // Keep the browser silenced at launch, but leave the in-game sound control enabled.
  const url = new URL("hook-havok/?play", origin).href;
  const finishPreferences = await startGameCoverage(page, {
    gameId: "hook-havok",
  });
  const menu = await openPreferences(page, url);
  const sound = menu.locator(".fui-player-sound");
  assert.equal(await sound.textContent(), "Sound on");
  await sound.click();
  assert.equal(await sound.textContent(), "Sound off");
  await menu.getByRole("slider", { name: "Effects volume" }).press("End");
  await menu.locator("#keyboard-mode").selectOption("mouse");
  await menu.locator("#touch-toggle").check();
  await menu.locator("#aim-mode").selectOption("free");
  // Flush this page's events before navigation replaces its execution context.
  await finishPreferences();
  const restored = await openPreferences(page, url);
  assert.equal(
    await restored.locator(".fui-player-sound").textContent(),
    "Sound off",
  );
  assert.equal(
    await restored.getByRole("slider", { name: "Effects volume" }).inputValue(),
    "100",
  );
  assert.equal(await restored.locator("#keyboard-mode").inputValue(), "mouse");
  assert.equal(await restored.locator("#touch-toggle").isChecked(), true);
  assert.equal(await restored.locator("#aim-mode").inputValue(), "free");
}
