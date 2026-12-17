/** Real camera and minimap controls, playtest interruption and same-page teardown. */
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { tradeAtFort } from "./coverage-shop.js";
import { newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions } from "../../../scripts/lib/main-menu.js";

async function openBattle(page: Page) {
  await openPlayOptions(page, "single");
  const play = page.getByRole("button", { name: "SOLO VS BOTS", exact: true });
  if (await play.isVisible()) await play.click();
  await page.locator(".ff-hud", { hasText: "right-click: move" }).waitFor();
}

async function inspectShop(page: Page) {
  await page.keyboard.press("b");
  const shop = page.locator(".ff-shop");
  await shop.locator(".ff-ware").first().waitFor();
  assert.equal(await shop.locator(".ff-sell:disabled").count(), 6);
  await shop.locator(".ff-close").click();
  await shop.waitFor({ state: "hidden" });
  await page.keyboard.press("1");
  assert.ok(await page.locator(".ff-item").first().isDisabled());
  assert.ok(await page.locator(".ff-board.ff-aiming").isHidden());
}

async function navigateMap(page: Page) {
  const minimap = page.locator(".ff-minimap");
  const armed = page.locator(".ff-amove.ff-lit");
  await page.locator(".ff-amove").click();
  await armed.waitFor();
  await minimap.click();
  assert.ok(await armed.isVisible(), "looking around leaves the order armed");
  await minimap.click({ button: "right", modifiers: ["Shift"] });
  assert.ok(await armed.isVisible(), "a queued route keeps the order armed");
  await minimap.click({ button: "right" });
  await armed.waitFor({ state: "hidden" });
  const board = page.locator("canvas.ff-board");
  const box = await board.boundingBox();
  assert.ok(box);
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 64, y + 16, { steps: 4 });
  await page.mouse.up();
  await page.mouse.wheel(0, -150);
  await page.keyboard.press("Home");
  await page.keyboard.press("f");
  await page.mouse.move(x + 3, y);
  await page.mouse.move(x, y);
  assert.match((await board.getAttribute("data-tile")) ?? "", /^\d+,\d+$/);
}

async function captureReport(page: Page) {
  const controls = await page.evaluateHandle(async (url) => {
    const api: typeof import("fuse-ui/playtest-input") = await import(url);
    return api;
  }, new URL("/packages/fuse-ui/src/playtest-input.ts", page.url()).href);
  await page.keyboard.press("a");
  const armed = page.locator(".ff-amove.ff-lit");
  await armed.waitFor();
  await controls.evaluate((api) => api.setPlaytestInputBlocked(document, true));
  try {
    await armed.waitFor({ state: "hidden" });
    await page.keyboard.press("a");
    assert.ok(
      await armed.isHidden(),
      "no commands while the report owns focus",
    );
    const capture = await controls.evaluate(async (api) => {
      const images = await api.playtestCanvasImages(document);
      const canvas =
        document.querySelector<HTMLCanvasElement>("canvas.ff-board")!;
      const url = images.get(canvas);
      if (!url)
        return {
          is3D: canvas.classList.contains("ff-board-3d"),
          captured: false,
        };
      const img = new Image();
      img.src = url;
      await img.decode();
      return {
        is3D: canvas.classList.contains("ff-board-3d"),
        captured:
          img.naturalWidth === canvas.width &&
          img.naturalHeight === canvas.height,
      };
    });
    assert.equal(
      capture.captured,
      capture.is3D,
      "only discarded WebGL drawing buffers need a captured copy",
    );
  } finally {
    await controls.evaluate((api) =>
      api.setPlaytestInputBlocked(document, false),
    );
  }
  await page.keyboard.press("a");
  await armed.waitFor();
  await page.goBack();
  await page.locator(".fui-main-menu").waitFor();
  assert.equal(await page.locator(".ff-board").count(), 0);
  assert.equal(
    await controls.evaluate(
      async (api) => (await api.playtestCanvasImages(document)).size,
    ),
    0,
  );
  await controls.dispose();
}

export async function checkOrders(
  browser: Browser,
  base: string,
  errors: string[],
) {
  const page = await newSmokePage(
    browser,
    { viewport: { width: 1280, height: 800 } },
    30000,
  );
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId: "fuse-front" });
  try {
    await page.goto(new URL("fusefront/?mute&quality=low", base).href);
    await openBattle(page);
    await inspectShop(page);
    await navigateMap(page);
    await captureReport(page);
    await tradeAtFort(page);
    await finish();
  } finally {
    await page.context().close();
  }
}
