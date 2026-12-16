import { hostRoom } from "./coverage-room.js";
import assert from "node:assert/strict";
import { checkRecap } from "./coverage-charts.js";
import { launchSelected, newSmokePage } from "../../scripts/lib/browser.js";
import { checkSinglePlayer } from "../../scripts/lib/check-single-player.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";

// Exercise the same transition as the built-game smoke, with Vite source maps.
const browser = await launchSelected("chrome", { args: ["--mute-audio"] });
try {
  const page = await newSmokePage(browser, {}, 30000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId: "fuse-particles" });
  const base = process.env.ONLINE_URL ?? "http://127.0.0.1:8787/";
  await page.goto(new URL("fuseparticles/?mute", base).href);
  await page.locator('.fui-main-menu[data-attract-state="running"]').waitFor();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await checkSinglePlayer(page, "fuse-particles");

  // The four cores selected in setup must reach the actual match, and the
  // keyboard should now operate the player's commands instead of the menu.
  const arena = page.locator(".fp-arena--fill");
  await arena.locator(".fp-arena__team--own").waitFor();
  assert.equal(await arena.locator(".fp-arena__team:visible").count(), 4);
  await page.keyboard.press("q");
  const build = page.getByRole("button", { name: "Build", exact: true });
  assert.equal(await build.getAttribute("aria-pressed"), "true");
  await page
    .getByRole("button", { name: "Tower site 1", exact: true })
    .waitFor();
  await page.keyboard.press("q");
  assert.equal(await build.getAttribute("aria-pressed"), "false");
  await checkRecap(page);
  await finish();
  const finishRoom = await startGameCoverage(page, {
    gameId: "fuse-particles",
  });
  await hostRoom(page, base);
  assert.deepEqual(errors, []);
  await finishRoom();
} finally {
  await browser.close();
}
