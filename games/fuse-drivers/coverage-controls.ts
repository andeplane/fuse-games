import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions } from "../../scripts/lib/main-menu.js";
import { openTopMenu } from "../../scripts/lib/top-menu.js";

async function hold(page: Page, name: string, during?: () => Promise<unknown>) {
  const button = page.locator(".fd-pad").getByTitle(name, { exact: true });
  await button.hover();
  await page.mouse.down();
  try {
    assert.equal(
      await button.evaluate((node) => node.classList.contains("active")),
      true,
      `${name} should engage`,
    );
    if (during) await during();
  } finally {
    await page.mouse.up();
  }
  assert.equal(
    await button.evaluate((node) => node.classList.contains("active")),
    false,
    `${name} should release`,
  );
}

async function controlLap(page: Page) {
  await page.waitForFunction(
    () => window.__driversRaceProbe?.().phase === "racing",
  );
  const start = await page.evaluate(
    () => window.__driversRaceProbe?.().trucks?.[0],
  );
  assert.ok(start && start.nitros > 0);
  await hold(page, "Steer left");
  await hold(page, "Steer right");
  assert.equal(
    await page.evaluate(() => window.__driversRaceProbe?.().held?.[0]),
    "firebomb",
  );
  await hold(page, "Use your Battle item", () =>
    page.waitForFunction(
      () => window.__driversRaceProbe?.().held?.[0] === null,
    ),
  );
  await hold(page, "Hold to accelerate", () =>
    page.waitForFunction(({ x, y }) => {
      const truck = window.__driversRaceProbe?.().trucks?.[0];
      return truck && (truck.x !== x || truck.y !== y);
    }, start),
  );
  await hold(page, "Use nitro", () =>
    page.waitForFunction((count) => {
      const truck = window.__driversRaceProbe?.().trucks?.[0];
      return truck && truck.nitros < count;
    }, start.nitros),
  );
}

async function battle(page: Page, base: string) {
  await page.goto(base + "fuse-drivers/?probe&mute");
  await openPlayOptions(page, "single");
  const start = page.getByRole("button", { name: "START RACE", exact: true });
  await page.getByLabel("Graphics", { exact: true }).selectOption("classic");
  await page.getByLabel("Rules", { exact: true }).selectOption("battle");
  await start.click();
  await page.locator(".fd-pad").waitFor();
  await controlLap(page);
  await openTopMenu(page);
  await page.locator(".fui-game-menu-lobby").click();
  await start.waitFor();
  assert.equal(await page.locator(".fd-pad").isVisible(), false);
}

const base = process.env.ONLINE_URL;
if (!base || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(base))
  throw new Error("Expected a local service URL");
const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  const finish = await startGameCoverage(page, { gameId: "fuse-drivers" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await battle(page, base);
  assert.deepEqual(errors, []);
  await finish();
} finally {
  await browser.close();
}
