/** Clear a real board, pause solo, and observe the same room score on the TV. */
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  openPlayOptions,
  takeHostSeat,
} from "../../../scripts/lib/main-menu.js";

const gameId = "fuse-frogs";
const url = new URL(
  gameId + "/",
  process.env.ONLINE_URL ?? "http://localhost:8787/",
);

async function clearFirstSwarm(page: Page) {
  await page
    .locator('.frogs-room[data-phase="running"] .ffr-board-canvas')
    .waitFor();
  await page.locator(".frogs-countdown").waitFor({ state: "hidden" });
  // Read only the current hit targets. The first swarm has one frog of the other colour.
  const frogs = await page.evaluate(() =>
    (
      window as typeof window & {
        __fuseFrogs: { frogs(): { x: number; y: number; cyan: boolean }[] };
      }
    ).__fuseFrogs.frogs(),
  );
  const target = frogs.find((frog) =>
    frogs.every((other) => frog === other || frog.cyan !== other.cyan),
  );
  assert.ok(target);
  assert.equal(await page.locator(".ffr-hud-count").innerText(), "0");
  await page.mouse.click(target.x, target.y);
  await page.locator(".ffr-hud-count").filter({ hasText: /^1$/ }).waitFor();
}

async function solo(page: Page) {
  await page.goto(url.href + "?mute");
  await page.waitForFunction(
    () =>
      document
        .querySelector<HTMLCanvasElement>(".fui-attract canvas")
        ?.getContext("2d")
        ?.getImageData(0, 0, 1, 1).data[3] === 255,
  );
  await openPlayOptions(page, "single");
  await clearFirstSwarm(page);
  await page.keyboard.press("Escape");
  await page.locator(".frogs-pause").waitFor();
  if (await page.locator("dialog[open]").count())
    await page.keyboard.press("Escape");
  await page.locator(".frogs-resume").click();
  await page.locator(".frogs-pause").waitFor({ state: "hidden" });
  await page
    .locator('.frogs-room[data-phase="over"] .fui-results')
    .waitFor({ timeout: 45_000 });
  await page
    .locator('.fui-results-actions button[data-action="rematch"]')
    .click();
  await clearFirstSwarm(page);
}

async function sharedTv(host: Page, tv: Page) {
  await host.goto(url.href + "?mute");
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  const code = new URL(host.url()).searchParams.get("room");
  assert.ok(code);
  await takeHostSeat(host, "Ada");
  await host.locator(".fui-roster-name", { hasText: "Ada" }).first().waitFor();
  await host.getByRole("checkbox", { name: /^Shared TV/ }).check();
  await host.getByRole("button", { name: "OPEN TV SCREEN" }).waitFor();
  await tv.goto(url.href + "?room=" + code + "&display=1&mute");
  await tv.locator(".fui-roster-name", { hasText: "Ada" }).first().waitFor();
  await host.locator(".frogs-start").click();
  await clearFirstSwarm(host);
  const card = tv.locator(".frogs-tv-card", { hasText: "Ada" });
  await card.locator(".ffr-hud-count").filter({ hasText: /^1$/ }).waitFor();
  assert.equal(
    await host.locator(".frogs-room").getAttribute("data-layout"),
    "controller",
  );
}

async function coveredPage(browser: Browser, errors: string[]) {
  const page = await newSmokePage(
    browser,
    { viewport: { width: 1050, height: 700 } },
    30000,
  );
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId });
  return { page, finish };
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const errors: string[] = [];
  const run = await coveredPage(browser, errors);
  await solo(run.page);
  const host = await coveredPage(browser, errors);
  const tv = await coveredPage(browser, errors);
  await sharedTv(host.page, tv.page);
  assert.deepEqual(errors, []);
  await run.finish();
  await host.finish();
  await tv.finish();
  console.log("Frog swarms cleared in solo, rematch and shared TV.");
} finally {
  await browser.close();
}
