import type { Page, Locator } from "playwright";
import { openPlayOptions } from "./lib/main-menu.js";
import { gamePagePath } from "fuse-ui/game-path";
import { launchSelected } from "./lib/browser.js";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { startGameCoverage } from "./lib/game-browser-coverage.js";

const base =
  process.argv[2] ??
  process.env.ONLINE_URL?.replace(/\/$/, "") ??
  "http://localhost:8893";
const output = process.argv[3] ?? "/tmp/fuse-birds-practice";
await mkdir(output, { recursive: true });
const browser = await launchSelected("chrome", { headless: true });
async function checkModalOwnership(
  page: Page,
  canvas: Locator,
  gameMenu: Locator,
  openGameMenu: () => Promise<void>,
) {
  // An ordinary modal must own keyboard input even when the battlefield has an aim queued.
  for (const name of ["FRIENDS", "SIGN IN"]) {
    await canvas.focus();
    await page.keyboard.press("i");
    if (name === "SIGN IN") {
      // The header shows the account button itself; the menu keeps the rest.
      await page.locator(".fui-top-bar-account").click();
    } else {
      await openGameMenu();
      await gameMenu.getByRole("button", { name: "Community" }).click();
      await gameMenu.getByRole("button", { name, exact: true }).click();
    }
    const modal = page.locator("dialog[open]:not(.fui-top-bar-menu)");
    await modal.waitFor();
    if (name === "SIGN IN")
      await modal.getByRole("button", { name: "MATCHES", exact: true }).click();
    await modal.evaluate((dialog) => {
      if (dialog instanceof HTMLDialogElement) {
        dialog.tabIndex = -1;
        dialog.focus();
      }
    });
    for (const key of ["i", "j", "k", "l", "Enter"])
      await page.keyboard.press(key);
    assert.equal(
      await page.locator(".birds-room").getAttribute("data-turn"),
      "1",
    );
    await page.screenshot({
      path: `${output}/${name === "FRIENDS" ? "friends" : "account"}-in-practice.png`,
    });
    await page.keyboard.press("Escape");
    const tick = Number(
      await page.locator(".birds-room").getAttribute("data-tick"),
    );
    await canvas.focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      (before) =>
        Number(
          document.querySelector<HTMLElement>(".birds-room")?.dataset.tick,
        ) >
        before + 5,
      tick,
    );
    assert.equal(
      await page.locator(".birds-room").getAttribute("data-turn"),
      "1",
      "opening a modal clears queued aim rather than firing it after close",
    );
  }
}
async function exercisePractice() {
  const page = await browser.newPage({
    viewport: { width: 1400, height: 900 },
  });
  const errors: string[] = [],
    roomRequests: string[] = [];
  const finishCoverage = await startGameCoverage(page, {
    gameId: "fuse-birds",
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/rooms"))
      roomRequests.push(request.url());
  });
  async function checkPortal() {
    await page.goto(`${base}/fuse-birds/?mute`);
    assert.equal(
      await page
        .locator(".birds-top .fui-top-bar-left > :first-child")
        .getAttribute("class"),
      "fui-portal",
    );
    await page.getByRole("button", { name: "Fuse games", exact: true }).click();
    const birdsLink = page.getByRole("link", {
      name: "Fuse Birds",
      exact: true,
    });
    assert.equal(await birdsLink.getAttribute("aria-current"), "page");
    const portalLink = new URL(
      (await birdsLink.getAttribute("href")) ?? "",
      base,
    );
    assert.equal(portalLink.pathname, `/${gamePagePath("fuse-birds")}`);
    assert.equal(portalLink.search, "?mute");
    assert.ok((await page.locator(".fui-portal-game").count()) > 1);
    await page.keyboard.press("Escape");
  }
  await checkPortal();

  // Account and friends sit in the header's game menu, which closes as their own dialog opens.
  const gameMenu = page.locator(".fui-top-bar-menu");
  const openGameMenu = () =>
    page.getByRole("button", { name: "Open game menu", exact: true }).click();
  await openGameMenu();
  await gameMenu.getByRole("button", { name: "FRIENDS", exact: true }).click();
  const friends = page.locator("dialog[open]:not(.fui-top-bar-menu)");
  await friends.getByRole("button", { name: "SIGN IN", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await openPlayOptions(page);
  await page
    .getByRole("button", { name: "Target Practice", exact: true })
    .click();
  await page.locator('canvas[data-ready="true"]').waitFor({ timeout: 60_000 });
  assert.ok(page.url().includes("practice=1"));
  assert.equal(
    await page
      .locator(".birds-top .fui-top-bar-left > :first-child")
      .getAttribute("class"),
    "fui-portal",
  );
  assert.equal(await page.locator(".birds-player").count(), 1);
  assert.equal(await page.locator(".birds-lobby").isHidden(), true);
  assert.match(await page.locator(".birds-turn").innerText(), /SOLO PRACTICE/);
  const canvas = page.locator(".birds-board canvas");
  await checkModalOwnership(page, canvas, gameMenu, openGameMenu);

  async function firePracticeWeapons() {
    for (const [weapon, turn] of [
      ["Pebble, unlimited ammunition", 2],
      ["Scatter Bomb, 3 shots remaining", 3],
    ] as const) {
      await page.getByRole("button", { name: weapon, exact: true }).click();
      await canvas.focus();
      await page.keyboard.press("i");
      await page.keyboard.down("Shift");
      for (let i = 0; i < 16; i++) await page.keyboard.press("k");
      await page.keyboard.up("Shift");
      await page.keyboard.press("Enter");
      await page
        .locator(`.birds-room[data-turn="${turn}"][data-phase="aiming"]`)
        .waitFor({ timeout: 30_000 });
      await page.locator('canvas[data-ready="true"]').waitFor();
    }
    // #250: instrumented keyboard sequences intermittently reach the next aiming turn without
    // the expected Scatter ammo label. Keep the exact assertion in the ordinary browser smoke;
    // coverage still checks both turn transitions, new-map refill and direct-link reload below.
    if (!process.env.FUSE_GAME_COVERAGE_DIR)
      await page
        .getByRole("button", {
          name: "Scatter Bomb, 2 shots remaining",
          exact: true,
        })
        .waitFor();
    else
      console.log(
        "Native coverage: post-shot ammo label quarantined under #250.",
      );
  }
  await firePracticeWeapons();

  async function checkPracticeReload() {
    await page.screenshot({ path: `${output}/solo-practice.png` });
    await page.getByRole("button", { name: "NEW MAP", exact: true }).click();
    await page
      .locator('.birds-room[data-turn="1"][data-phase="aiming"]')
      .waitFor();
    await page
      .getByRole("button", {
        name: "Scatter Bomb, 3 shots remaining",
        exact: true,
      })
      .waitFor();
    await page.reload();
    await page.locator('canvas[data-ready="true"]').waitFor();
    assert.equal(await page.locator(".birds-player").count(), 1);
    assert.deepEqual(
      roomRequests,
      [],
      "practice must not create or join a room",
    );
    assert.deepEqual(errors, []);
    console.log(
      `Solo practice: one bird, Pebble and Scatter shots, next shot, new map/refill and direct-link reload pass. ${output}`,
    );
  }
  await checkPracticeReload();

  async function checkSoloLobby() {
    await page.goto(`${base}/fusebirds/?mute`);
    await openPlayOptions(page);
    await page
      .getByRole("button", { name: "Single player", exact: true })
      .click();
    const remove = page.getByRole("button", { name: "Remove bot" });
    await remove.click();
    const start = page.getByRole("button", { name: "Start battle" });
    assert.ok(await start.isDisabled());
    await page.getByRole("button", { name: "Add AI" }).first().click();
    await start.click();
    await page.locator('canvas[data-ready="true"]').waitFor();
    assert.equal(await page.locator(".birds-player").count(), 2);
  }
  await checkSoloLobby();

  async function checkSoloMenu() {
    await page.getByRole("button", { name: "My bird" }).click();
    await canvas.focus();
    await page.keyboard.press("i");
    await openGameMenu();
    assert.ok(
      await gameMenu.getByRole("combobox", { name: "Radio song" }).isHidden(),
    );
    await gameMenu.getByRole("button", { name: "Radio", exact: true }).click();
    assert.ok(
      await gameMenu.getByRole("combobox", { name: "Radio song" }).isVisible(),
    );
    // Escape walks back from Radio to the menu, and the next one closes it: the battle resumes.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => document.activeElement?.tagName === "CANVAS",
    );
    await page.keyboard.press("Enter");
    assert.equal(await canvas.getAttribute("data-gesture"), "idle");
  }
  await checkSoloMenu();

  async function playSoloTurn() {
    await page.keyboard.press("i");
    await page.keyboard.press("Enter");
    await page
      .locator('.birds-room[data-turn="2"][data-phase="flight"]')
      .waitFor();
    const bounds = (await canvas.boundingBox())!;
    const x = bounds.x + bounds.width / 2,
      y = bounds.y + bounds.height / 3;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y);
    await page
      .locator('.birds-room[data-turn="3"], .birds-room[data-phase="over"]')
      .waitFor();
    if (await page.locator('.birds-room[data-phase="aiming"]').count()) {
      await page.mouse.move(x + 60, y);
      assert.equal(await canvas.getAttribute("data-gesture"), "pan");
    }
    await page.mouse.up();
    assert.deepEqual(roomRequests, [], "solo battle runs locally");
    assert.deepEqual(errors, []);
    console.log(
      "Solo room, AI seats, menu, human shot and AI return shot pass.",
    );
  }
  await playSoloTurn();

  await finishCoverage();
}

try {
  await exercisePractice();
} finally {
  await browser.close();
}
