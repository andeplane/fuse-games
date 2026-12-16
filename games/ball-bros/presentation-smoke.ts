import assert from "node:assert/strict";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";
import { openTopMenu } from "../../scripts/lib/top-menu.js";
import type { Page } from "playwright";

const origin = process.env.ONLINE_URL ?? "http://localhost:8792/";
const browser = await launchSelected("chrome");
async function checkPortraitFallback(page: Page) {
  await page.goto(new URL("ball-bros/?mute", origin).href);
  await openPlayOptions(page);
  await page
    .getByRole("combobox", { name: "Core avatar" })
    .selectOption("dragon");
  await page.screenshot({
    path: "artifacts/ball-bros-avatar-choice.png",
    fullPage: true,
  });
  // Documented asset impairment: abort the optional portrait sheet, never inject game state.
  await page.route("**/avatars/neon-heads.png", (route) => route.abort());
  await openPlayOptions(page, "single");
  await page.getByText("GET READY · 2", { exact: true }).waitFor();
  assert.equal(await page.locator(".scorecard").count(), 5);
  await openTopMenu(page);
  await page.getByRole("button", { name: "Radio", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Radio", exact: true })
    .getByRole("button", { name: "RADIO OFF", exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.screenshot({
    path: "artifacts/ball-bros-portrait-fallback.png",
    fullPage: true,
  });
}
async function checkRoomLobby(page: Page) {
  await openTopMenu(page);
  await page.getByRole("button", { name: /^main menu$/i }).click();
  await page.unroute("**/avatars/neon-heads.png");
  await openPlayOptions(page);
  await page.getByRole("button", { name: "Host room", exact: true }).click();
  await page.waitForURL(/room=/);
  await takeHostSeat(page, "Pilot");
  await page.locator(".fui-roster-name", { hasText: "Pilot" }).waitFor();
  await page
    .locator(".fui-room-open-slot")
    .getByRole("button", { name: "Add AI", exact: true })
    .first()
    .click();
  await page.locator(".fui-roster-name", { hasText: "Sparks" }).waitFor();
  await page.screenshot({
    path: "artifacts/ball-bros-phase3-lobby.png",
    fullPage: true,
  });
  await openTopMenu(page);
  await page.getByRole("button", { name: /^main menu$/i }).click();
  await page.locator(".fui-main-menu").waitFor();
}
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors: string[] = [];
  const finishCoverage = await startGameCoverage(page, { gameId: "ball-bros" });
  page.on("pageerror", (e) => errors.push(e.message));
  await checkPortraitFallback(page);
  assert.deepEqual(errors, []);
  await checkRoomLobby(page);
  console.log(
    "PASS: avatar picker, optional portrait failure, radio remains off and live room lobby; muted screenshots saved.",
  );
  await finishCoverage();
} finally {
  await browser.close();
}
