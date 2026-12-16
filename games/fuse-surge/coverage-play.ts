/** Play a one-round room match against a bot through the normal lobby and controls. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";
import type { View } from "./src/online/game.js";

// The documented ?debug reader observes the folded room frame, without writing to the simulation.
type RoomWindow = typeof window & { fuseSurge: { view(): View } };

async function selectRule(page: Page, setting: string, value: number) {
  const choice = page.locator(
    `dialog[open] [data-setting="${setting}"] button[data-value="${value}"]`,
  );
  await choice.click();
  await choice.and(page.locator('[aria-pressed="true"]')).waitFor();
}

async function hostMatch(page: Page) {
  await openPlayOptions(page);
  await page.getByRole("button", { name: "Host room", exact: true }).click();
  await takeHostSeat(page, "Rider");
  await page
    .locator(".fui-room-open-slot .fui-slot-ai:visible")
    .first()
    .click();
  await page.locator(".fs-start:enabled").waitFor();
  await page.locator(".fui-room-configure").click();
  await selectRule(page, "hits", 2);
  await selectRule(page, "target", 1);
  await page.keyboard.press("Escape");
  await page.locator(".fs-start").click();
  await page
    .locator('.fs-room[data-phase="play"] .fs-canvas canvas.fs-layer-flat')
    .waitFor();
  const match = await page.evaluate(() =>
    (window as RoomWindow).fuseSurge.view(),
  );
  assert.equal(match.play.hits, 2);
  assert.equal(match.play.target, 1);
  assert.equal(match.roster.length, 2);
  const humans = match.roster.filter((seat) => !seat.bot);
  assert.equal(humans.length, 1);
  return humans[0]!.id;
}

async function dodge(page: Page, id: string) {
  await page.keyboard.down("ArrowDown");
  try {
    await page.waitForFunction(
      (id) =>
        (window as RoomWindow).fuseSurge
          .view()
          .world?.riders.some(
            (rider) => rider.id === id && rider.duck && !rider.air,
          ),
      id,
    );
  } finally {
    await page.keyboard.up("ArrowDown");
  }
  await page.keyboard.down("ArrowUp");
  try {
    await page.waitForFunction(
      (id) =>
        (window as RoomWindow).fuseSurge
          .view()
          .world?.riders.some(
            (rider) =>
              rider.id === id && rider.air && rider.y > 0 && !rider.reeling,
          ),
      id,
    );
  } finally {
    await page.keyboard.up("ArrowUp");
  }
}

async function finishRound(page: Page) {
  await page.locator('.fs-room[data-stage="over"]').waitFor();
  const result = await page.evaluate(() =>
    (window as RoomWindow).fuseSurge.view(),
  );
  assert.ok(result.winners.length > 0);
  assert.deepEqual(
    result.winners,
    result
      .world!.riders.filter((rider) => rider.wins > 0)
      .map((rider) => rider.id),
  );
  await page
    .getByRole("button", { name: "Back to lobby", exact: true })
    .click();
  await page
    .locator('.fs-room[data-stage="lobby"] .fs-start:enabled')
    .waitFor();
}

const base = process.env.ONLINE_URL ?? "http://localhost:8792/";
const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const page = await newSmokePage(
    browser,
    { viewport: { width: 1100, height: 800 } },
    30_000,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId: "fuse-surge" });
  await page.goto(new URL("fuse-surge/?mute&debug&look=classic", base).href);
  const rider = await hostMatch(page);
  await dodge(page, rider);
  await finishRound(page);
  assert.deepEqual(errors, []);
  await finish();
  console.log(
    "PASS: host changed settings, ducked, jumped, finished a match and returned to the lobby.",
  );
} finally {
  await browser.close();
}
