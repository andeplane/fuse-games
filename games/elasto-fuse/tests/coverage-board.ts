/** Check a fresh rider's level access, paged times and recovery from a malformed score. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import { LEVEL_BOARD_PAGE_SIZE } from "../src/level-times.js";
import { checkDrawing } from "./coverage-drawing.js";

const base = process.env.ONLINE_URL ?? "http://localhost:8787/";
const home = new URL("elastofuse/?mute", base);
const rows = (page: Page) => page.locator(".ef-level-times tbody tr");

async function openHome(page: Page) {
  await page.goto(home.href);
  await page
    .getByRole("button", { name: "Leaderboards", exact: true })
    .waitFor();
}

async function loadTimes(page: Page) {
  await page.getByRole("button", { name: "Leaderboards", exact: true }).click();
  await page.waitForURL(/leaderboards/);
  await rows(page).first().waitFor();
  assert.equal(await rows(page).count(), LEVEL_BOARD_PAGE_SIZE);
  const play = rows(page).getByRole("link");
  assert.equal(await play.count(), 1, "only the first level is unlocked");
  assert.match((await play.getAttribute("aria-label")) ?? "", /^Play level 1 /);
  await page
    .getByRole("button", { name: "Load more levels", exact: true })
    .click();
  await rows(page).nth(LEVEL_BOARD_PAGE_SIZE).waitFor();
  assert.equal(await rows(page).count(), 2 * LEVEL_BOARD_PAGE_SIZE);
  assert.equal(await play.count(), 1);
}

// Use local response fixtures for those records that would require signed-in uploads.
async function retryRecords(page: Page) {
  let requests = 0;
  await page.route(
    "**/api/games/elasto-fuse/level-times?from=0",
    async (route) => {
      const first = ++requests === 1;
      const leaders = [
        { name: "Ada", steps: first ? -1 : 1250 },
        { name: "Bea", steps: 1800 },
      ];
      const standings = [
        { name: "Ada", records: 3 },
        { name: "Bea", records: 3 },
        { name: "Cy", records: 1 },
      ];
      const levels = Array.from(
        { length: LEVEL_BOARD_PAGE_SIZE },
        (_, index) => (index === 0 ? leaders : []),
      );
      await route.fulfill({ json: { levels, standings } });
    },
  );
  await page.reload();
  await page.getByText("Could not load times.", { exact: true }).waitFor();
  assert.equal(await rows(page).count(), 0);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await rows(page).first().waitFor();
  assert.equal(requests, 2);
  const standings = page.getByRole("table", { name: "Overall standings" });
  assert.deepEqual(
    await standings.locator("tbody tr td:first-child").allTextContents(),
    ["1", "1", "3"],
  );
  const best = rows(page).first();
  assert.deepEqual(
    await best.locator("td span:first-child").allTextContents(),
    ["Ada", "Bea"],
  );
  assert.equal(await best.locator(".ef-record-time").count(), 2);
}

async function playUnlocked(page: Page) {
  await rows(page).first().getByRole("link").click();
  await page.locator('.ef-room[data-level="0"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get("solo"), "1");
  await checkDrawing(page);
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const page = await newSmokePage(
    browser,
    { viewport: { width: 1280, height: 800 } },
    30000,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Collect the active document before Chromium discards it on reload or navigation.
  for (const visit of [openHome, loadTimes, retryRecords, playUnlocked]) {
    const finish = await startGameCoverage(page, { gameId: "elasto-fuse" });
    await visit(page);
    await finish();
  }
  assert.deepEqual(errors, []);
  console.log(
    "Elasto level times paged, recovered, ranked ties and launched an unlocked level.",
  );
} finally {
  await browser.close();
}
