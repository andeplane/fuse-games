/** Exercise a local week, including the in-progress save and the portrait handoff. */
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions } from "../../scripts/lib/main-menu.js";

const DESKTOP = { width: 1140, height: 760 };
const PHONE = { width: 390, height: 844 };

async function pauseForHelp(page: Page) {
  const paused = page.locator(".fl-paused");
  await page.locator("button.fl-pause").click();
  await paused
    .getByRole("button", { name: "HOW TO PLAY", exact: true })
    .click();
  await page.locator("button.fl-tour-skip").click();
  await paused.waitFor();
  await paused.getByRole("button", { name: "RESUME", exact: true }).click();
  await paused.waitFor({ state: "hidden" });
}

async function putChecklistAway(page: Page) {
  const head = page.locator("button.fl-checklist-head");
  await head.waitFor();
  const expanded = await head.getAttribute("aria-expanded");
  assert.ok(expanded === "true" || expanded === "false");
  await head.click();
  assert.equal(
    await head.getAttribute("aria-expanded"),
    String(expanded !== "true"),
  );
  await page.locator("button.fl-checklist-close").click();
  await head.waitFor({ state: "hidden" });
}

async function playThroughMonday(page: Page) {
  await startWeek(page);
  await putChecklistAway(page);
  await pauseForHelp(page);
  await visitJobHub(page);
  await saveAndResume(page);
  await advanceWeek(page);
}

async function startWeek(page: Page) {
  await openPlayOptions(page, "single");
  await page.locator("button.fl-start-game").click();
  await page
    .locator(
      '.fl-room[data-phase="running"][data-part="week"] .fl-stage canvas',
    )
    .waitFor();
  await page.locator(".fl-stage canvas").waitFor();
  await page.locator("button.fl-tour-next").click();
  await page.locator("button.fl-tour-back").click();
  await page.locator("button.fl-tour-skip").click();
  await page.locator(".fl-tour").waitFor({ state: "hidden" });
}

async function visitJobHub(page: Page) {
  const job = page
    .getByRole("navigation", { name: "Places" })
    .getByRole("button", { name: "Job Hub", exact: true });
  await job.focus();
  await page.keyboard.press("Enter");
  await page.locator(".fl-panel:not([hidden])").waitFor();
  const panel = await page.locator(".fl-panel:not([hidden])").innerText();

  assert.match(panel, /Job Hub/i);
  assert.match(panel, /\$\d+\.\d\d\/h/);
  await page
    .getByRole("button", { name: "Back to the street", exact: true })
    .click();
}
async function saveAndResume(page: Page) {
  await page.keyboard.press("p");
  await page.locator(".fl-paused:not([hidden])").waitFor();
  await page
    .getByRole("button", { name: "SAVE AND QUIT", exact: true })
    .click();

  await openPlayOptions(page, "single");
  await page.getByRole("button", { name: "CONTINUE", exact: true }).click();
  await page.locator(".fl-paused:not([hidden])").waitFor();
  await page.getByRole("button", { name: "RESUME", exact: true }).click();
  await page.locator(".fl-paused").waitFor({ state: "hidden" });
}

async function advanceWeek(page: Page) {
  await page.setViewportSize(PHONE);
  await page.locator(".fl-stage canvas").waitFor();
  await page.locator(".fl-end-week").click();
  await page.locator(".fl-ready").waitFor();
  await page.locator(".fl-ready").click();
  await page
    .locator('.fl-room[data-week="2"][data-part="week"] .fl-stage canvas')
    .waitFor();
}

const base = process.env.ONLINE_URL;
assert.ok(
  base && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(base),
  "Use the local coverage harness",
);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const errors: string[] = [];
  const page = await browser.newPage({ viewport: DESKTOP });
  page.on("pageerror", (e) => errors.push(e.message));
  const finish = await startGameCoverage(page, { gameId: "fuse-lane" });
  await page.goto(new URL("fuse-lane/?mute", base).href);
  await playThroughMonday(page);
  assert.deepEqual(errors, []);

  await finish();
} finally {
  await browser.close();
}
