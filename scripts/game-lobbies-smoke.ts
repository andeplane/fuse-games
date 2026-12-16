import {
  checkMenuLayout,
  checkParticlesSetup,
  checkVolleyChoices,
  checkAttract,
  checkAboutAndHelp,
} from "./lib/lobby-menus.js";
import {
  checkVolleyHelp,
  checkGuestPreferences,
  checkGuestReadiness,
} from "./lib/lobby-guests.js";
import {
  checkRoomConfiguration,
  checkModes,
  startAdmission,
  checkAdmission,
} from "./lib/lobby-configuration.js";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, writeFile, mkdir } from "node:fs/promises";
import { launchSelected } from "./lib/browser.js";
import { checkGameMenu } from "./lib/check-game-menu.js";
import { checkSinglePlayer } from "./lib/check-single-player.js";
import { topMenuToggle } from "./lib/top-menu.js";
import type { Locator, Page } from "playwright";

/** Real menu → room → admission paths. No injected game state or browser API replacements. */
const base = process.env.ONLINE_URL ?? "http://127.0.0.1:8787/";
const evidence = process.env.SMOKE_SHOTS ?? "artifacts/game-lobbies";
const gamesDir = new URL("../games/", import.meta.url);
// Match Vite's game pages and leave headless engines out of the browser run.
const games = (await readdir(gamesDir, { withFileTypes: true }))
  .filter(
    (entry) =>
      entry.isDirectory() &&
      existsSync(new URL(`${entry.name}/index.html`, gamesDir)),
  )
  .map((entry) => entry.name)
  .sort();
await mkdir(evidence, { recursive: true });
const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
const results: { game: string; error?: string; ai?: string }[] = [];
async function checkLauncher() {
  // The Cup launcher shares the menu but has its own columns and featured games.
  const home = await browser.newPage();
  await home.goto(new URL("?home&mute", base).href);
  const front = home.locator(".home-stage");
  const play = front.getByRole("button", { name: "Play", exact: true });
  await play.waitFor();
  await home.evaluate(() => document.fonts.ready);
  async function checkLauncherSize(viewport: {
    width: number;
    height: number;
  }) {
    await home.setViewportSize(viewport);
    const title = await front.locator("h1").boundingBox();
    assert.ok(title && title.x >= 0 && title.x + title.width <= viewport.width);
    const position = await play.boundingBox();
    assert.ok(position && position.y + position.height <= viewport.height);
    if (viewport.width === 360) {
      const nav = await front
        .locator(".fui-main-menu-nav:visible")
        .boundingBox();
      const games = await front.locator(".home-featured").boundingBox();
      assert.ok(nav && games && games.y >= nav.y + nav.height);
    }
    await play.click();
    const host = front.getByRole("button", { name: "Host Party" });
    assert.deepEqual(await host.boundingBox(), position);
    await front
      .getByRole("button", { name: "Join Party" })
      .click({ trial: true });
    await front.getByRole("button", { name: "Single Game" }).click();
    await home.locator(".home-catalogue").waitFor();
    await home.keyboard.press("Escape");
    await host.waitFor();
    await front.getByRole("button", { name: "Back", exact: true }).click();
    await play.waitFor();
  }

  for (const viewport of [
    { width: 360, height: 800 },
    { width: 800, height: 360 },
    { width: 1440, height: 900 },
  ]) {
    await checkLauncherSize(viewport);
  }
  await home.close();
}
async function checkSettings(page: Page, settings: Locator, game: string) {
  if (!(await settings.isVisible())) return;
  await settings.click();
  const dialog = page.locator("dialog[open]");
  await dialog.waitFor();
  if (game === "cyberfuse")
    await dialog.getByText("Difficulty", { exact: true }).click();
  const select = dialog.locator("select:enabled").first();
  if (await select.count()) {
    const next = await select.locator("option").nth(1).getAttribute("value");
    if (next !== null) await select.selectOption(next);
    await page.locator("dialog[open]").waitFor();
  }
  await page.keyboard.press("Escape");
}

async function checkAI(page: Page, room: Locator, ai: Locator, game: string) {
  const hasAI =
    (await ai.count()) > 0 && (await ai.isVisible()) && (await ai.isEnabled());
  // #250: Hook's settings/arena transition intermittently makes this AI click
  // non-actionable. Keep its other menu/room checks and every other game's AI flow.
  const quarantineAI =
    game === "hook-havok" &&
    process.env.CI === "true" &&
    process.env.LOBBY_HOOK_AI_QUARANTINE === "1";
  if (hasAI && !quarantineAI) {
    await ai.click();
    await page.waitForFunction(() =>
      /^2\s*\//.test(
        document.querySelector(".fui-room-count")?.textContent ?? "",
      ),
    );
    await room
      .locator('.fui-room-open-slot[data-slot="0"].fui-slot-occupied')
      .waitFor();
  }
  return { hasAI, quarantineAI };
}

async function checkControllerAudio(page: Page, room: Locator) {
  await room.getByRole("checkbox", { name: /shared tv/i }).check();
  await room.getByRole("button", { name: /^start match$/i }).click();
  await page.locator("#app.controller-mode").waitFor();
  await (await topMenuToggle(page)).click();
  const menu = page.getByRole("dialog", { name: /^game menu$/i });
  await menu.getByRole("button", { name: /^player options$/i }).click();
  const options = page.getByRole("dialog", { name: /^player options$/i });
  await options.waitFor();
  assert.equal(
    await options.getByRole("slider", { name: /^radio volume$/i }).count(),
    0,
    "controller volume is managed on the TV",
  );
  await options.getByRole("button", { name: /^back$/i }).click();
  await menu.getByRole("button", { name: /^radio$/i }).click();
  const radio = page.getByRole("dialog", { name: /^radio$/i });
  await radio
    .getByText("Use the radio on the shared TV.", { exact: true })
    .waitFor();
  assert.equal(
    await radio
      .getByRole("button", {
        name: /^(radio (on|off)|next radio track)$/i,
      })
      .count(),
    0,
    "a controller never drives TV playback",
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}

function recordSuccess(
  game: string,
  errors: string[],
  { hasAI, quarantineAI }: Awaited<ReturnType<typeof checkAI>>,
) {
  assert.deepEqual(errors, [], "browser exceptions after menu interactions");
  results.push({
    game,
    ai: quarantineAI
      ? "quarantined under #250"
      : hasAI
        ? "added"
        : "unsupported or unavailable",
  });
  if (quarantineAI)
    console.log(
      "Hook Havok AI admission quarantined under #250; other menu/room checks remain.",
    );
  console.log(`PASS ${game}`);
}

function describePage(page: Page) {
  // What the page was showing: a room that fell back to its menu or reported an error says so here, not in the timeout.
  return page
    .evaluate(() =>
      [
        document.body.className,
        ...[
          ...document.querySelectorAll<HTMLElement>(
            '[data-state="error"], [role="alert"], [role="status"]',
          ),
        ].map((node) => node.textContent?.trim().slice(0, 120)),
      ]
        .filter(Boolean)
        .join(" | "),
    )
    .catch(() => "page gone");
}

async function checkSolo(
  page: Page,
  game: string,
  onStep: (name: string) => void,
) {
  await page.goto(new URL(`${game}/?mute`, base).href);
  if (game === "fuse-volley") {
    onStep("solo team choices");
    await checkVolleyChoices(page, { game, base });
    onStep("menu");
  }
  if (game === "fuse-particles") {
    onStep("solo setup");
    await checkParticlesSetup(page);
    await page.goto(new URL(`${game}/?mute`, base).href);
    onStep("menu");
  }
  const menu = await checkAttract(page, game);
  await checkAboutAndHelp(page, game, menu);
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 800, height: 360 },
    { width: 1440, height: 1000 },
  ]) {
    onStep(`title and Play menu at ${viewport.width}×${viewport.height}`);
    await page.setViewportSize(viewport);
    const play = await checkMenuLayout(page, false);
    await menu.getByRole("button", { name: "Play", exact: true }).click();
    assert.deepEqual(
      await checkMenuLayout(page, true),
      play,
      "Single player takes Play’s place",
    );
    if (viewport.width !== 1440)
      await menu.getByRole("button", { name: "Back", exact: true }).click();
  }
  onStep("single player continuity");
  await checkSinglePlayer(page, game);
}

async function checkGame(game: string) {
  const newContext = () =>
    browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
  let context = await newContext();
  let page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors: string[] = [];
  let step = "menu";
  page.on("pageerror", (error) => errors.push(error.message));
  async function hostGame() {
    // Solo can remember a player name. Hosting tests start with no identity
    // so the first seat stays open until we exercise the admission form.
    await context.close();
    context = await newContext();
    page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(new URL(`${game}/?mute`, base).href);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    step = "host room";
    await page.getByRole("button", { name: "Host room", exact: true }).click();
    step = "empty room and QR";
    const room = page.locator(".fui-room-layout");
    await room.waitFor();
    // Fuse Particles prompts for a name when the room opens. Check that the
    // host can dismiss admission and inspect the empty room before joining.
    if (game === "fuse-particles") {
      const admission = room.locator(".fui-slot-admission[open]");
      await admission
        .getByRole("button", { name: "Back", exact: true })
        .click();
      await admission.waitFor({ state: "hidden" });
    }
    await checkGameMenu(page, game);
    await checkRoomConfiguration(page, game, room);
    await checkModes(page, game, room);
    await startAdmission(page, room);
    step = "host admission";
    await checkAdmission(page, room);
    return room;
  }
  async function checkGuest(room: Locator) {
    const visit = { page, room, browser, game, base };
    if (game === "fuse-volley") {
      step = "volley lobby help";
      await checkVolleyHelp(visit);
    }
    if (game === "fuse-craft") {
      step = "guest device preferences";
      await checkGuestPreferences(visit);
    }
    if (game === "fusemania") {
      step = "Fusemania guest readiness";
      await checkGuestReadiness(visit);
    }
  }
  async function checkRoom(room: Locator) {
    const settings = room.getByRole("button", {
      name: "Room settings",
      exact: true,
    });
    step = "settings";
    await checkSettings(page, settings, game);
    const ai = room
      .locator('.fui-room-open-slot[data-slot="0"]')
      .getByRole("button", { name: /^Add AI$/i })
      .first();
    step = "AI admission";
    const admission = await checkAI(page, room, ai, game);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      "phone room overflows horizontally",
    );
    if (game === "ball-bros") {
      step = "shared TV controller audio";
      await checkControllerAudio(page, room);
    }
    recordSuccess(game, errors, admission);
  }
  try {
    await checkSolo(page, game, (name) => {
      step = name;
    });
    const room = await hostGame();
    await checkGuest(room);
    await checkRoom(room);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ game, error: `${step}: ${message}` });
    const showing = await describePage(page);
    console.error(
      `FAIL ${game} at ${step}: ${message.slice(0, 350)}\n  page: ${showing}`,
    );
  } finally {
    await context.close();
  }
}
try {
  await checkLauncher();
  for (const game of games) {
    if (
      process.env.SMOKE_GAMES &&
      !process.env.SMOKE_GAMES.split(",").includes(game)
    )
      continue;
    await checkGame(game);
  }
} finally {
  await browser.close();
}
await writeFile(`${evidence}/results.json`, JSON.stringify(results, null, 2));
assert.ok(
  results.length > 0 && results.every((result) => !result.error),
  "all game menu and room flows pass",
);
