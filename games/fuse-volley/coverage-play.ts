import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { checkRoomControls, checkTouchInput } from "./coverage-controls.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";

// Use the same rendered position probe as the input latency check. A key event
// alone isn't a successful play until we see our player move on the court.
async function moveOnCourt(page: Page) {
  const canvas = page.locator("canvas.fv-canvas");
  await canvas.waitFor();
  const active = page.locator(
    'main[data-screen="play"][data-riding="true"]:is([data-phase="serve"],[data-phase="rally"])',
  );
  await active.waitFor();
  const position = await page.waitForFunction(
    "Number.isFinite(window.__fuseVolleyProbe?.x) && window.__fuseVolleyProbe",
  );
  const { x } = (await position.jsonValue()) as { x: number };
  await position.dispose();
  await page.keyboard.down("ArrowRight");
  try {
    await page.waitForFunction((start: number) => {
      const probe = Reflect.get(window, "__fuseVolleyProbe") as
        { x: number } | undefined;
      return probe && probe.x > start;
    }, x);
  } finally {
    await page.keyboard.up("ArrowRight");
  }
}

async function hostTeamGame(page: Page, url: string) {
  await page.goto(url);
  await openPlayOptions(page);
  await page.getByRole("button", { name: "Host room", exact: true }).click();
  await page.waitForURL((u) => u.searchParams.has("room"));
  await takeHostSeat(page, "Ada");
  const lobby = page.locator("main[data-screen=lobby]");
  await checkRoomControls(page);
  await lobby.locator('button[data-format="2v2v2"]').click();
  await page.locator('main[data-format="2v2v2"]').waitFor();
  await page.getByRole("button", { name: "START MATCH", exact: true }).click();
  await page
    .locator(
      'main[data-screen="play"][data-format="2v2v2"][data-riding="true"]',
    )
    .waitFor();
  await page.locator("canvas.fv-canvas").waitFor();
}

const base = process.env.ONLINE_URL;
if (!base || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(base))
  throw new Error("Expected a local ONLINE_URL from the coverage runner");
const url = new URL("fuse-volley/?mute&mode=1v1&probe", base).href;
const browser = await chromium.launch({ headless: true, channel: "chrome" });
try {
  const page = await browser.newPage({
    viewport: { width: 1220, height: 800 },
  });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const finishSolo = await startGameCoverage(page, { gameId: "fuse-volley" });
  await page.goto(url);
  await openPlayOptions(page, "single");
  await page.waitForURL((u) => u.searchParams.get("solo") === "1");
  await moveOnCourt(page);
  await finishSolo();
  const finish = await startGameCoverage(page, { gameId: "fuse-volley" });
  await hostTeamGame(page, url);
  assert.deepEqual(errors, []);
  await finish();
  await checkTouchInput(browser, url);
  console.log(
    "Fuse Volley moved the solo player on court and started a three-team room from the host seat.",
  );
} finally {
  await browser.close();
}
