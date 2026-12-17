/** Finish a muted solo chart through the real local room, then repeat against its three battle bots. */
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  BATTLE_MODE,
  SCORE_MODE,
  TAP,
  TICK_MS,
  type WorldView,
} from "../src/engine/index.js";
import { RESUME_MS } from "../src/app/pause.js";
import { keys } from "../src/app/session.js";

const gameId = "fusemania";
const song = "arcade-adventure";
const home = process.env.ONLINE_URL ?? "http://localhost:8787/";
const playing = 'main[data-stage="running"][data-song="' + song + '"]';
const primary = '.fui-results-actions button[data-action="primary"]';
const arrowKeys = ["ArrowLeft", "ArrowDown", "ArrowUp", "ArrowRight"];

interface GameWindow extends Window {
  fusemania: {
    view(): WorldView;
    clock(): { roomMs: number; held: boolean };
    latency(): { touches: number };
    notes(): [number, number, number][];
  };
}

function songTime(page: Page) {
  return page.evaluate(
    () => (window as unknown as GameWindow).fusemania.clock().roomMs,
  );
}

async function checkPause(page: Page) {
  const pad = page.locator(".fm-touch .fm-pad-0");
  const bounds = await pad.boundingBox();
  assert.ok(bounds);
  await page.touchscreen.tap(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  assert.equal(await page.locator(".fm-pad.held").count(), 0);
  const touches = await page.evaluate(
    () => (window as unknown as GameWindow).fusemania.latency().touches,
  );
  assert.equal(touches, 1);
  await page.keyboard.press("Escape");
  const resume = page.getByRole("button", { name: "RESUME", exact: true });
  assert.ok(await resume.isVisible());
  const held = await songTime(page);
  await page.clock.fastForward(RESUME_MS);
  assert.equal(await songTime(page), held);
  await page.keyboard.press("Escape");
  await page.clock.fastForward(RESUME_MS - TICK_MS);
  assert.equal(await songTime(page), held);
  await page.clock.runFor(TICK_MS * 3);
  assert.ok((await songTime(page)) > held);
}

// The page clock is paused between commands. Step onto the first tap using the
// game's read-only diagnostics and let the usual keyboard and room code judge it.
async function playTap(page: Page) {
  const notes = await page.evaluate(() =>
    (window as unknown as GameWindow).fusemania.notes(),
  );
  const tap = notes.find(([, , kind]) => kind === TAP);
  assert.ok(tap);
  const [target, column] = tap;
  // Let the room process all the intervening ticks before sending a key.
  const delta = Math.round(target - (await songTime(page)));
  const settle = TICK_MS * 4;
  assert.ok(delta > settle);
  await page.clock.fastForward(delta - settle);
  await page.clock.runFor(settle);
  await page.keyboard.press(arrowKeys[column]!);
  await page.clock.runFor(TICK_MS * 3);
  const state = await page.evaluate(() =>
    (window as unknown as GameWindow).fusemania.view(),
  );
  assert.ok(state.players[0]!.score > 0, "a timed tap scores");
}

async function finishSong(page: Page) {
  const end = await page.evaluate(
    () => (window as unknown as GameWindow).fusemania.view().endMs,
  );
  // Skip only idle time. The runtime still processes the chart and every miss,
  // with its normal frame budget. Wait for its own results screen to publish.
  await page.clock.fastForward(
    Math.ceil(end - (await songTime(page))) + TICK_MS,
  );
  await page.clock.resume();
  await page.locator(primary).waitFor();
  assert.equal(await page.locator(primary).textContent(), "PLAY AGAIN");
  const result = await page.evaluate(() =>
    (window as unknown as GameWindow).fusemania.view(),
  );
  assert.equal(result.phase, "over");
  assert.ok(result.ms >= end);
  return result;
}

async function checkRun(page: Page, result: WorldView) {
  assert.equal(result.players.length, 1);
  const player = result.players[0]!;
  const counts = await page.locator(".fm-count-row dd").allTextContents();
  assert.deepEqual(counts.slice(0, 6).map(Number), player.counts.slice(0, 6));
  assert.ok(player.rating > 0);
  const best = await page.evaluate(
    (prefix) =>
      Object.keys(localStorage)
        .filter((key) => key.startsWith(prefix))
        .map((key) => localStorage.getItem(key)),
    keys(gameId).best(song, ""),
  );
  assert.deepEqual(best, [String(player.rating)]);
  assert.equal(
    await page.locator(".fm-ranked-status").textContent(),
    "Sign in to save song highscores.",
  );
  await page.locator(".fm-graph[aria-label]").waitFor({ state: "attached" });
  assert.match(
    (await page.locator(".fm-graph").getAttribute("aria-label"))!,
    /^Timing of 1 steps:/,
  );
  await page.locator(primary).click();
}

async function checkBattle(page: Page, result: WorldView) {
  assert.equal(result.players.filter((player) => player.bot).length, 3);
  const rows = page.locator(".fui-results-standings tbody tr");
  const places = await rows.locator("td:first-child").allTextContents();
  assert.deepEqual(places.map(Number), [1, 2, 3, 4]);
  const you = result.players.find((player) => !player.bot)!;
  assert.equal(
    Number(
      await page
        .locator(".fui-results-standings tbody tr.is-you td:first-child")
        .textContent(),
    ),
    you.place,
  );
  assert.equal(
    await page.locator(".fm-ranked-status").textContent(),
    "Battle and custom songs are unranked.",
  );
  assert.equal(await page.locator(".fm-judgments tbody tr").count(), 4);
  await page.keyboard.press("Enter");
}

async function play(browser: Browser, mode: number) {
  await using page = await newSmokePage(
    browser,
    { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true },
    30_000,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId });
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 10_000);
  await page.goto(
    new URL(`fusemania/?solo=1&song=${song}&chart=0&mode=${mode}&mute`, home)
      .href,
  );
  await page.locator(playing).waitFor({ state: "attached" });
  await page.clock.runFor(TICK_MS * 6);
  assert.equal(
    await page.evaluate(
      () => (window as unknown as GameWindow).fusemania.clock().held,
    ),
    false,
  );
  if (mode === SCORE_MODE) {
    await checkPause(page);
    await playTap(page);
    await checkRun(page, await finishSong(page));
  } else await checkBattle(page, await finishSong(page));
  await page.locator(playing).waitFor();
  assert.equal(await page.locator(primary).isVisible(), false);
  assert.deepEqual(errors, []);
  await finish();
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  await play(browser, SCORE_MODE);
  await play(browser, BATTLE_MODE);
  console.log(
    "Fusemania pause, touch, tap score, chart best, battle rankings and rematches passed.",
  );
} finally {
  await browser.close();
}
