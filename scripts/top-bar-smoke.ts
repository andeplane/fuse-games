import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import type { Browser, Locator, Page } from "playwright";
import { launchSelected } from "./lib/browser.js";

const base = process.env.ONLINE_URL ?? "http://127.0.0.1:8787/";

async function checkMutedHeader(top: Locator, game: string) {
  await top.waitFor();
  assert.equal(await top.count(), 1, `${game}: one shared header`);
  const hasSound = !["dice", "fuse-drivers", "fuse-lane"].includes(game);
  const sound = top.locator(".fui-top-bar-sound:visible");
  assert.equal(
    await sound.count(),
    hasSound ? 1 : 0,
    `${game}: one master sound control`,
  );
  if (hasSound)
    assert.equal(
      await sound.isDisabled(),
      true,
      `${game}: preview stays muted`,
    );
  assert.equal(
    await top.evaluate((node) => getComputedStyle(node).backgroundColor),
    "rgba(0, 0, 0, 0)",
  );
}

async function checkAccountLabels(top: Locator, game: string) {
  const account = top.locator(".fui-top-bar-account");
  await account.waitFor();
  const before = await account.boundingBox();
  assert.ok(before);
  // Geometry fixture: exercise the exact labels emitted by account loading/sign-in/rating updates.
  for (const label of [
    "Andeplane\n955 ELO",
    "Andeplane\n1,000 ELO",
    "A long account name\n10,000 ELO",
  ]) {
    await top.locator(".fui-top-bar-account-source").evaluate((node, text) => {
      node.textContent = text;
    }, label);
    await account.filter({ hasText: label }).waitFor();
    const next = await account.boundingBox();
    assert.ok(next);
    assert.equal(
      next.height,
      before.height,
      `${game}: account height must not jump`,
    );
    assert.equal(
      next.width,
      before.width,
      `${game}: account width must not jump`,
    );
  }
  return account;
}

async function checkMenuAndPhoneLayout(
  page: Page,
  top: Locator,
  account: Locator,
  game: string,
) {
  await top
    .getByRole("button", { name: "Open game menu", exact: true })
    .click();
  await top.locator(".fui-top-bar-menu[open]").waitFor();
  await page.keyboard.press("Escape");
  await top.locator(".fui-top-bar-menu[open]").waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    `${game}: phone overflow`,
  );
  const bounds = await account.boundingBox();
  assert.equal(bounds?.height, 44);
}

async function checkRoomHeader(page: Page, game: string) {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Host room", exact: true }).click();
  await page.locator(".fui-room-layout").waitFor();
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    const header = await page.locator(".fui-top-bar:visible").boundingBox();
    const room = await page.locator(".fui-room-layout").boundingBox();
    assert.ok(header && room);
    assert.ok(
      room.y >= header.y + header.height,
      `${game}: room clears header`,
    );
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page
    .locator(".fui-top-bar:visible")
    .getByRole("button", { name: "Open game menu", exact: true })
    .click();
  await page.locator(".fui-top-bar-menu[open]").waitFor();
  await page.keyboard.press("Escape");
}

async function checkGameHeader(browser: Browser, game: string) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(new URL(`${game}/?mute`, base).href);
    const top = page.locator(".fui-top-bar:visible");
    await checkMutedHeader(top, game);
    const account = await checkAccountLabels(top, game);
    await checkMenuAndPhoneLayout(page, top, account, game);
    await checkRoomHeader(page, game);
    assert.deepEqual(errors, [], `${game}: browser errors`);
    console.log(`PASS ${game}`);
  } finally {
    await context.close();
  }
}

const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  // Use the same entry points as Vite. Headless engines have no header to check.
  const gamesDir = new URL("../games/", import.meta.url);
  const selected = process.env.SMOKE_GAMES
    ? process.env.SMOKE_GAMES.split(",")
    : undefined;
  const games = (await readdir(gamesDir, { withFileTypes: true }))
    .filter(
      (entry) =>
        entry.isDirectory() &&
        existsSync(new URL(`${entry.name}/index.html`, gamesDir)),
    )
    .map((entry) => entry.name);
  for (const game of selected ?? []) {
    assert.ok(games.includes(game), `No game page for ${game}`);
  }
  for (const game of games) {
    if (selected && !selected.includes(game)) continue;
    await checkGameHeader(browser, game);
  }
} finally {
  await browser.close();
}
