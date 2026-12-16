import {
  checkTopBarInWindow,
  checkSharedMenu,
  checkRidersMenu,
} from "./lib/menu-layout.js";
import { openPlayOptions, takeHostSeat } from "./lib/main-menu.js";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import type { Page } from "playwright";
import {
  checkBombersLocalResume,
  checkBombersDisplay,
  checkBombersArrows,
} from "./lib/menu-bombers.js";
import {
  checkKeyboardResume,
  openGameMenu,
  collapsed,
} from "./lib/menu-keyboard.js";

import { launchSelected, newSmokePage } from "./lib/browser.js";
import { smokeTimeout } from "./smoke-timeout.js";

/** Real, isolated play paths. Run against the built local room service with ONLINE_URL.
 * Screenshots are actual play, and phone emulation is not physical-device evidence.
 * BROWSER=webkit selects WebKit; SMOKE_SHOTS selects the ignored evidence directory.
 * SMOKE_GAMES is an optional comma-separated game list for a focused follow-up.
 * SMOKE_EVIDENCE can explicitly save representative screenshots for a pull request.
 */
const base = process.env.ONLINE_URL ?? "http://127.0.0.1:8787/";
const shots = process.env.SMOKE_SHOTS ?? "artifacts/shared-menu-controls";
const evidence = process.env.SMOKE_EVIDENCE ?? shots;
await Promise.all([
  mkdir(shots, { recursive: true }),
  mkdir(evidence, { recursive: true }),
]);
const browser = await launchSelected("chrome", {
  headless: true,
  ...(process.env.BROWSER === "webkit" ? {} : { args: ["--mute-audio"] }),
});
const results: object[] = [];
const failures: string[] = [];

interface GameFlow {
  id: string;
  route: string;
  start: string;
  solo?: boolean;
}
const games: readonly GameFlow[] = [
  { id: "fuse-riders", route: "fuse-riders/", start: "", solo: true },
  { id: "fuse-bombers", route: "fuse-bombers/", start: "START", solo: true },
  {
    id: "fuse-choppers",
    route: "fuse-choppers/",
    start: "TAKE OFF",
    solo: true,
  },
  {
    id: "fuse-freight",
    route: "fuse-freight/",
    start: "START THE TRAINS ▶",
    solo: true,
  },
  { id: "fuse-axe", route: "fuse-axe/", start: "START", solo: true },
  { id: "dice", route: "dice/", start: "START MATCH", solo: true },
  { id: "fuse-craft", route: "fuse-craft/", start: "" },
  { id: "fuse-lane", route: "fuse-lane/", start: "START" },
  { id: "hook-havok", route: "hook-havok/", start: "" },
];
const selected = process.env.SMOKE_GAMES?.split(",");
assert.ok(
  !selected || selected.every((id) => games.some((game) => game.id === id)),
  "SMOKE_GAMES names current games",
);

async function start(page: Page, game: GameFlow): Promise<void> {
  const url = new URL(game.route, base);
  url.searchParams.set("mute", "");
  if (game.solo) url.searchParams.set("solo", "1");
  if (game.id === "fuse-bombers") url.searchParams.set("debug", "");
  await page.goto(url.href);
  if (game.id === "fuse-craft") {
    await openPlayOptions(page, "single");
    await page.locator('[data-action="new-game"]').click();
    await page.locator('[data-action="mode-sandbox"]').click();
    await page.locator('[data-action="start"]').click();
    return;
  }
  if (game.id === "hook-havok") {
    await openPlayOptions(page);
    await page.getByRole("button", { name: "Host room", exact: true }).click();
    await takeHostSeat(page, "Menu smoke");
    // The room is a page over the arena: START begins the round and shows the arena.
    await page.getByRole("button", { name: "START", exact: true }).click();
    return;
  }
  if (game.id === "fuse-lane") {
    // A game on this device: Single player's setup, then its START.
    await openPlayOptions(page, "single");
    await page.locator(".fl-start-game").click();
    await page.locator(".fl-tour-skip").click();
    return;
  }
  if (game.start) {
    const button = page.getByRole("button", { name: game.start, exact: true });
    const guide = page.locator(".fui-round-controls:visible");
    await guide.or(button).first().waitFor({ state: "visible" });
    if (!(await guide.count())) await button.click();
  }
}

async function checkTownOnlineResume(): Promise<void> {
  await using page = await newSmokePage(
    browser,
    {
      viewport: { width: 1440, height: 900 },
    },
    20_000,
  );
  // Fusetown exposes its online room by link only. Create a real room through the production API,
  // store only the host capability, then join/start through the actual lobby; no world is injected.
  const response = await page.request.post(
    new URL("api/rooms?gameId=fuse-lane", base).href,
  );
  assert.ok(response.ok(), "Fusetown room is created by the service");
  const room = (await response.json()) as { code: string; token: string };
  await page.addInitScript(({ code, token }) => {
    localStorage.setItem(`fuse-lane-room-${code}`, token);
  }, room);
  await page.goto(new URL(`fuse-lane/?room=${room.code}&mute`, base).href);
  await takeHostSeat(page, "Menu smoke");
  await page
    .getByRole("button", { name: /^Add AI$/i, exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "START MATCH", exact: true }).click();
  await page.locator(".fl-room[data-phase='running']").waitFor();
  for (const close of ["resume", "escape"] as const) {
    await openGameMenu(page);
    if (close === "escape") await page.keyboard.press("Escape");
    else
      await page
        .getByRole("button", { name: "BACK TO GAME", exact: true })
        .click();
    await page.locator(".fl-game:focus").waitFor();
    assert.equal(
      await page
        .locator(".fl-game")
        .evaluate((game) => document.activeElement === game),
      true,
      `Fusetown online: ${close} focuses play`,
    );
  }
  await page.keyboard.press("Enter");
  await page.locator(".fl-briefing").waitFor({ state: "hidden" });
  await collapsed(page);
  results.push({
    game: "fuse-lane",
    onlineKeyboardAfterResumeAndEscape: true,
  });
}

async function checkStartup(page: Page, game: GameFlow) {
  await start(page, game);
  const guide = page.locator(".fui-round-controls:visible").first();
  await guide.waitFor({ state: "visible" });
  assert.ok(
    (await guide.locator(".fui-controls-row").count()) > 0,
    `${game.id}: startup controls are populated`,
  );
  assert.ok(
    await guide.getAttribute("data-round"),
    `${game.id}: startup controls identify this round`,
  );
  await page.screenshot({ path: `${shots}/${game.id}-startup.png` });
  await checkTopBarInWindow(page, game.id);
  if (game.id === "fuse-bombers")
    await page.screenshot({
      path: `${evidence}/bombers-round-controls.png`,
    });
  await guide.waitFor({ state: "hidden", timeout: smokeTimeout(30_000) });
}

async function checkPlay(page: Page, game: GameFlow) {
  if (["fuse-bombers", "dice", "hook-havok", "fuse-lane"].includes(game.id)) {
    await checkKeyboardResume(page, game.id);
    results.push({ game: game.id, keyboardAfterResumeAndEscape: true });
  }
  if (game.id === "fuse-bombers") await checkBombersArrows(page, results);

  if (game.id === "fuse-riders") await checkRidersMenu(page);
  else await checkSharedMenu(page);
}

async function checkGame(game: GameFlow) {
  await using page = await newSmokePage(
    browser,
    {
      viewport: { width: 1440, height: 900 },
    },
    20_000,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await checkStartup(page, game);
    await checkPlay(page, game);

    assert.deepEqual(errors, [], `${game.id}: browser errors`);
    results.push({
      game: game.id,
      startupControls: true,
      menu: true,
      errors,
    });
  } catch (error) {
    failures.push(
      `${game.id}: ${error instanceof Error ? error.message : String(error)}`,
    );
    console.error(failures.at(-1));
    await page
      .screenshot({ path: `${shots}/${game.id}-failure.png` })
      .catch(() => {});
  }
}

async function checkPhoneMenu(phone: Page) {
  await start(
    phone,
    games.find((game) => game.id === "fuse-bombers")!,
  );
  await phone.locator(".fui-round-controls").waitFor({ state: "visible" });
  assert.match(await phone.locator(".fui-round-controls").innerText(), /FIRE/);
  await phone.locator(".fui-game-menu-trigger").click();
  const panel = phone.locator(".fui-game-menu-panel");
  const box = await panel.boundingBox();
  assert.ok(
    box &&
      box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= 391 &&
      box.y + box.height <= 845,
    "phone menu fits the viewport",
  );
  await phone.screenshot({ path: `${evidence}/bombers-phone-menu.png` });
  await panel.getByRole("button", { name: "CONTROLS", exact: true }).click();
  assert.match(
    await panel.locator(".fui-game-menu-controls").innerText(),
    /FIRE/,
  );
  results.push({
    game: "fuse-bombers",
    phoneMenu: true,
    phoneTouchHelp: true,
  });
}

// A narrow, touch-enabled browser exercises the actual phone control wording and menu geometry.
async function checkPhone() {
  await using phone = await newSmokePage(
    browser,
    {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    },
    20_000,
  );
  try {
    await checkPhoneMenu(phone);
  } catch (error) {
    failures.push(
      `phone: ${error instanceof Error ? error.message : String(error)}`,
    );
    await phone
      .screenshot({ path: `${shots}/phone-failure.png` })
      .catch(() => {});
  }
}

const run = { browser, base, shots, results };
try {
  for (const game of games.filter(
    (game) => !selected || selected.includes(game.id),
  )) {
    await checkGame(game);
  }
  await checkPhone();

  try {
    await checkBombersDisplay(run);
  } catch (error) {
    failures.push(
      `shared TV: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  try {
    await checkBombersLocalResume(run);
  } catch (error) {
    failures.push(
      `local Bombers: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!selected || selected.includes("fuse-lane")) {
    try {
      await checkTownOnlineResume();
    } catch (error) {
      failures.push(
        `online Fusetown: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
} finally {
  await browser.close();
}
const report = {
  base,
  browser: process.env.BROWSER ?? "chrome",
  results,
  failures,
};
await writeFile(`${shots}/report.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
assert.deepEqual(
  failures,
  [],
  "all shared menu and startup control flows pass",
);
