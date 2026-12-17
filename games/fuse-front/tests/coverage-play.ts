/** Host a room, choose both heroes and play through the pixel battlefield controls. */
import { checkOrders } from "./coverage-orders.js";
import { checkAudioGraph } from "./audio-graph.js";
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  openPlayOptions,
  takeHostSeat,
} from "../../../scripts/lib/main-menu.js";

async function changeHero(page: Page, slot: number) {
  const dialog = page.locator("dialog[open]");
  const opener = page.locator('[data-room-action="hero:' + slot + '"]');
  await opener.click();
  await dialog.locator('.ff-seat.ff-on[data-slot="' + slot + '"]').waitFor();
  const hero = dialog.locator(".ff-hero.ff-free").first();
  const name = await hero.locator("b").innerText();
  await hero.click();
  await dialog.locator(".ff-hero.ff-mine b", { hasText: name }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await opener.and(page.locator(":focus")).waitFor();
}

async function hostBattle(page: Page) {
  await page.locator('.fui-main-menu[data-attract-state="running"]').waitFor();
  await openPlayOptions(page);
  await page.getByRole("button", { name: "Host room", exact: true }).click();
  await takeHostSeat(page, "Ada");
  await page.locator(".fui-roster-name", { hasText: "Ada" }).first().waitFor();
  const modes = page.locator(".fui-room-modes");
  await modes.getByRole("button", { name: "2V2", exact: true }).click();
  await modes.locator("button.ff-on", { hasText: "2V2" }).waitFor();
  await modes.getByRole("button", { name: "1V1", exact: true }).click();
  await modes.locator("button.ff-on", { hasText: "1V1" }).waitFor();
  await page.locator('.fui-room-open-slot[data-slot="1"] .fui-slot-ai').click();
  await changeHero(page, 1);
  await changeHero(page, 0);
  await page.locator(".fui-room-configure").click();
  const maps = page.locator("dialog[open] .ff-maps");
  const choice = maps.locator("button:not(.ff-on)").first();
  const label = await choice.innerText();
  await choice.click();
  await maps.locator("button.ff-on", { hasText: label }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "START", exact: true }).click();
  await page.locator("p.ff-hud", { hasText: "right-click: move" }).waitFor();
}

async function inspectMatch(page: Page) {
  const board = page.locator(".ff-score-board");
  await page.keyboard.down("Backquote");
  try {
    await board.locator(".ff-score-row.ff-own").waitFor();
    assert.equal(await board.locator(".ff-score-row").count(), 2);
  } finally {
    await page.keyboard.up("Backquote");
  }
  await board.waitFor({ state: "hidden" });
  await page.keyboard.press("b");
  const shop = page.locator(".ff-shop");
  await shop.waitFor();
  const tabs = await shop.locator(".ff-tab").all();
  assert.equal(tabs.length, 4);
  for (const tab of tabs) {
    await tab.click();
    await tab.and(page.locator(".ff-lit")).waitFor();
    assert.ok((await shop.locator(".ff-buy").count()) > 0);
  }
  await page.keyboard.press("Escape");
  await shop.waitFor({ state: "hidden" });
}

async function move(page: Page) {
  const board = page.locator("canvas.ff-board:not(.ff-board-3d)");
  const box = await board.boundingBox();
  assert.ok(box);
  const x = box.x + box.width / 2,
    y = box.y + box.height * 0.43;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y + 20, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, -130);
  await page.keyboard.press("Home");
  await page.keyboard.press("z");
  await page.keyboard.press("x");
  await page.keyboard.press("f");
  await page.keyboard.press("a");
  await page.locator(".ff-amove.ff-lit").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".ff-amove.ff-lit").waitFor({ state: "hidden" });
  await page.locator(".ff-queue").click();
  await page.locator(".ff-queue.ff-lit").waitFor();
  const before = await board.getAttribute("data-hero");
  assert.ok(before);
  await page.mouse.click(box.x + box.width * 0.6, y, { button: "right" });
  await page.waitForFunction((before) => {
    const current =
      document.querySelector<HTMLCanvasElement>(".ff-board")?.dataset.hero;
    return !!current && current !== before;
  }, before);
  await page.locator(".ff-queue").click();
  await page.locator(".ff-queue.ff-lit").waitFor({ state: "hidden" });
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const page = await newSmokePage(
    browser,
    { viewport: { width: 1360, height: 840 } },
    30000,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId: "fuse-front" });
  const base = process.env.ONLINE_URL ?? "http://localhost:8787/";
  const url = new URL("fusefront/?mute&2d", base).href;
  await page.goto(url);
  await hostBattle(page);
  await inspectMatch(page);
  await move(page);
  await finish();
  await page.context().close();
  await checkOrders(browser, base, errors);
  const audioPage = await newSmokePage(
    browser,
    { viewport: { width: 1100, height: 800 } },
    30000,
  );
  audioPage.on("pageerror", (error) => errors.push(error.message));
  await checkAudioGraph(audioPage, url);
  assert.deepEqual(errors, []);
  console.log(
    "Host changed the teams, heroes and map, inspected the score and shop, and queued a path.",
  );
} finally {
  await browser.close();
}
