/** Check a turn from both seats. The longer Dice smoke covers refresh, round results and TV. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  openPlayOptions,
  takeHostSeat,
} from "../../../scripts/lib/main-menu.js";

const gameId = "dice";
const url = new URL(
  gameId + "/",
  process.env.ONLINE_URL ?? "http://localhost:8787/",
);

async function joinTable(host: Page, guest: Page) {
  await host.goto(url.href + "?mute");
  // Wait for the menu's asynchronously loaded background to paint a frame.
  await host.waitForFunction(
    () =>
      document
        .querySelector<HTMLCanvasElement>(".fui-attract canvas")
        ?.getContext("2d")
        ?.getImageData(0, 0, 1, 1).data[3] === 255,
  );
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  const code = new URL(host.url()).searchParams.get("room");
  assert.ok(code);
  await takeHostSeat(host, "Ada");
  await host.locator(".fui-roster-name", { hasText: "Ada" }).first().waitFor();
  await guest.goto(url.href + "?mute&room=" + code);
  await takeHostSeat(guest, "Bea");
  await host.locator(".fui-roster-name", { hasText: "Bea" }).first().waitFor();
  await host.getByRole("button", { name: "START MATCH", exact: true }).click();
  for (const page of [host, guest]) {
    await page
      .locator('.dice-room[data-phase="running"] .dice-player.you')
      .waitFor();
    await page.locator(".dice-player.current").waitFor();
  }
}

async function playTurn(player: Page, opponent: Page) {
  await player.locator(".dice-roll:enabled").waitFor();
  await player.locator(".dice-room").focus();
  await player.keyboard.press("r");
  const die = player.locator(".dice-die:not(.blank)");
  await die.waitFor();
  const label = await die.getAttribute("aria-label");
  assert.match(label ?? "", / rolled [1-6]$/);
  await opponent.waitForFunction(
    (value) =>
      document.querySelector(".dice-die")?.getAttribute("aria-label") === value,
    label,
  );
  const roll = Number(label?.slice(-1));
  for (const page of [player, opponent]) {
    assert.equal(await page.locator(".dice-pip.on").count(), roll);
    assert.equal(
      await page.locator(".dice-hold").isEnabled(),
      page === player && roll !== 1,
    );
  }
  if (roll !== 1) await player.locator(".dice-hold").click();
  await opponent.locator(".dice-roll:enabled").waitFor();
  await player.locator(".dice-roll:disabled").waitFor();
  const banked = roll === 1 ? "0" : String(roll);
  assert.equal(
    await player.locator(".dice-player.you .dice-player-score").textContent(),
    banked,
  );
  assert.equal(
    await opponent
      .locator(".dice-player:not(.you) .dice-player-score")
      .textContent(),
    banked,
  );
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const host = await newSmokePage(
    browser,
    { viewport: { width: 1100, height: 800 } },
    30000,
  );
  const guest = await newSmokePage(
    browser,
    { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    30000,
  );
  const errors: string[] = [];
  for (const page of [host, guest])
    page.on("pageerror", (error) => errors.push(error.message));
  const finishHost = await startGameCoverage(host, { gameId });
  const finishGuest = await startGameCoverage(guest, { gameId });
  await joinTable(host, guest);
  if (await host.locator(".dice-roll").isEnabled()) await playTurn(host, guest);
  else await playTurn(guest, host);
  assert.deepEqual(errors, []);
  await finishHost();
  await finishGuest();
  console.log("Both seats saw the same roll, score and turn change.");
} finally {
  await browser.close();
}
