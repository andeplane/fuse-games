/** Ride the shipped first track with real keyboard input and the app's recorded course timing. */
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import { KEYS } from "../src/app/controls.js";
import { RECORDED, rideBits } from "../src/app/rides.js";
import { keys } from "../src/app/session.js";
import {
  LEVELS,
  centiseconds,
  SOLO_COUNTDOWN,
  STEPS_PER_SECOND,
} from "../src/engine/index.js";

const gameId = "elasto-fuse";
const home = process.env.ONLINE_URL ?? "http://localhost:8787/";
const first = LEVELS[0]!.id;
const finishStep = RECORDED.rides[first]!.steps;
const controls = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"];

async function inputChange(
  page: Page,
  { old, next }: { old: number; next: number },
) {
  for (const key of controls) {
    const bit = KEYS[key]!;
    if ((old & bit) === (next & bit)) continue;
    if (next & bit) await page.keyboard.down(key);
    else await page.keyboard.up(key);
  }
}

async function ride(page: Page) {
  // The page starts a solo countdown at launch. Make each key transition
  // halfway through the intended physics step, immune to worker scheduling.
  const at = (step: number) =>
    Math.round(((SOLO_COUNTDOWN + step + 0.5) * 1000) / STEPS_PER_SECOND);
  let elapsed = 0,
    held = 0;
  for (const [step, bits] of rideBits(first).entries()) {
    if (step >= finishStep) break;
    if (held === bits) continue;
    await page.clock.runFor(at(step) - elapsed);
    elapsed = at(step);
    await inputChange(page, { old: held, next: bits });
    held = bits;
  }
  await page.clock.runFor(at(finishStep) + 500 - elapsed);
  await inputChange(page, { old: held, next: 0 });
  await page.clock.resume();
}

async function verifyResult(page: Page, action: "retry" | "next") {
  await page.locator('.ef-room[data-stage="over"]').waitFor();
  const saved = await page.evaluate(
    (key) => localStorage.getItem(key),
    keys(gameId).best(first),
  );
  assert.equal(
    saved,
    String(centiseconds(finishStep)),
    "saved best matches the recorded ride",
  );
  const actions = page.locator(".fui-results-actions");
  const onward = actions.locator('button[data-action="next"]');
  assert.equal(
    await onward.isVisible(),
    true,
    await actions.allTextContents().then((rows) => rows.join(" ")),
  );
  assert.equal(await onward.textContent(), "NEXT MAP");
  if (action === "retry") {
    await actions.locator('button[data-action="rematch"]').click();
    await page
      .locator('.ef-room[data-level="0"][data-stage="running"]')
      .waitFor();
  } else {
    await page.locator(".ef-room").focus();
    await page.keyboard.press("Enter");
    await page
      .locator('.ef-room[data-level="1"][data-stage="running"]')
      .waitFor();
    assert.equal(new URL(page.url()).searchParams.get("level"), "1");
  }
  assert.equal(await onward.isVisible(), false);
}

async function play(browser: Browser, action: "retry" | "next") {
  await using page = await newSmokePage(
    browser,
    { viewport: { width: 720, height: 400 } },
    30_000,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId });
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 10_000);
  await page.goto(new URL("elastofuse/?mute&solo=1&level=0", home).href);
  await page
    .locator('.ef-room[data-stage="running"]')
    .waitFor({ state: "attached" });
  await ride(page);
  assert.deepEqual(errors, []);
  await verifyResult(page, action);
  assert.deepEqual(errors, []);
  await finish();
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  await play(browser, "retry");
  await play(browser, "next");
  console.log(
    "Elasto Fuse recorded keyboard ride, saved best, retry and next map passed",
  );
} finally {
  await browser.close();
}
