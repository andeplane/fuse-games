import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Browser, Page } from "playwright";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";
import { openTopMenu } from "../../scripts/lib/top-menu.js";
import type { WorkshopBlueprint } from "./src/game/machine.js";
import { FREE_WORKSHOP } from "./src/game/machine-parts.js";

const puzzle = (page: Page) => page.getByLabel("Puzzle", { exact: true });
const board = (page: Page) =>
  page.getByRole("group", { name: "Machine workbench" });
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function saveParts(page: Page) {
  const pending = page.waitForEvent("download");
  await button(page, "Save machine").click();
  const path = await (await pending).path();
  assert.ok(path);
  const file = JSON.parse(await readFile(path, "utf8")) as {
    blueprint: WorkshopBlueprint;
  };
  return file.blueprint.parts;
}

async function placeIncline(page: Page, url: string) {
  await page.goto(url);
  await openPlayOptions(page, "single");
  await puzzle(page).selectOption(String(FREE_WORKSHOP));
  await button(page, "Open workshop").click();
  await button(page, "Incline").click();
  await board(page).press("Enter");
  await button(page, "Undo").and(page.locator(":enabled")).waitFor();
  const parts = await saveParts(page);
  assert.equal(parts.length, 1);
  const part = parts[0]!;
  assert.deepEqual([part.x, part.y, part.flip], [320, 200, false]);
  return part;
}

async function runAndRewind(page: Page) {
  await board(page).press("Space");
  await button(page, "Rewind").click();
  await button(page, "Run machine").waitFor();
}

async function editWorkshop(page: Page, url: string) {
  const part = await placeIncline(page, url);
  const canvas = board(page);
  await canvas.press("Enter");
  await canvas.press("ArrowRight");
  await canvas.press("Shift+ArrowUp");
  assert.equal(
    await canvas.getAttribute("aria-description"),
    "Cursor 328, 199",
  );
  // Placements snap to pairs of pixels, so take one more fine step to commit a vertical move.
  await canvas.press("Shift+ArrowUp");
  await canvas.press("Enter");
  await canvas.press("f");
  await runAndRewind(page);
  const moved = [{ ...part, x: 328, y: 198, flip: true }];
  assert.deepEqual(await saveParts(page), moved);
  await canvas.press("Enter");
  await button(page, "Flip").and(page.locator(":enabled")).waitFor();
  await canvas.press("Delete");
  await button(page, "Flip").and(page.locator(":disabled")).waitFor();
  assert.deepEqual(await saveParts(page), []);
  await canvas.press("Control+z");
  await runAndRewind(page);
  assert.deepEqual(await saveParts(page), moved);
}

async function invite(host: Page, guest: Page, url: string) {
  await host.goto(url);
  await openPlayOptions(host);
  await button(host, "Host room").click();
  await host.waitForURL((location) => location.searchParams.has("room"));
  await takeHostSeat(host, "Aster");
  await guest.goto(host.url());
  await takeHostSeat(guest, "Birch");
  await host.locator(".fui-slot-occupant").nth(1).getByText("Birch").waitFor();
  await button(guest, "Sit here").first().click();
  await host.locator(".fui-slot-occupant").nth(2).getByText("Birch").waitFor();
  const room = new URL(host.url()).searchParams.get("room");
  assert.ok(room);
  return room;
}

async function checkDisplay(tv: Page, code: string) {
  await tv.locator(".fui-slot-occupant").nth(2).getByText("Birch").waitFor();
  const params = new URL(tv.url()).searchParams;
  assert.equal(params.get("room"), code);
  assert.equal(params.get("display"), "1");
  assert.ok(params.has("mute"));
  assert.equal(await puzzle(tv).inputValue(), "1");
}

async function visitPuzzle(host: Page, guest: Page, tv: Page) {
  await button(host, "Start puzzle").click();
  for (const page of [host, guest, tv])
    await page.locator(".if-bench-board:visible").waitFor();
  assert.equal(await button(tv, "Run machine").count(), 0);
  await openTopMenu(host);
  await host.locator(".fui-game-menu-lobby").click();
  for (const page of [host, guest, tv]) {
    await puzzle(page).waitFor();
    assert.equal(await puzzle(page).inputValue(), "1");
  }
}

async function sharedPuzzle(host: Page, guest: Page, url: string) {
  const code = await invite(host, guest, url);
  await puzzle(host).selectOption("1");
  // These two choices send complete settings. Wait for the room to adopt the puzzle first.
  await puzzle(guest)
    .locator('option[value="1"]:checked')
    .waitFor({ state: "attached" });
  assert.ok(await puzzle(guest).isDisabled());
  await host.getByRole("checkbox", { name: /Shared TV/i }).check();
  const [tv] = await Promise.all([
    host.context().waitForEvent("page"),
    button(host, "OPEN TV SCREEN").click(),
  ]);
  const errors: string[] = [];
  tv.on("pageerror", (error) => errors.push(error.message));
  try {
    await checkDisplay(tv, code);
    await visitPuzzle(host, guest, tv);
    assert.deepEqual(errors, []);
  } finally {
    await tv.close();
  }
}

async function checkWorkshop(browser: Browser, base: string) {
  const errors: string[] = [];
  async function sample() {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 900 },
    });
    page.on("pageerror", (error) => errors.push(error.message));
    const finish = await startGameCoverage(page, { gameId: "incredible-fuse" });
    return { page, finish };
  }
  const url = base + "incrediblefuse/?mute";
  const host = await sample();
  const solo = await sample();
  await editWorkshop(solo.page, url);
  await solo.finish();
  await solo.page.goto("about:blank");
  const guest = await sample();
  await sharedPuzzle(host.page, guest.page, url);
  assert.deepEqual(errors, []);
  await Promise.all([host.finish(), guest.finish()]);
}

const base = process.env.ONLINE_URL;
if (!base || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(base))
  throw new Error("Expected a local service URL");
const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  await checkWorkshop(browser, base);
} finally {
  await browser.close();
}
