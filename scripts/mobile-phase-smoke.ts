import type { Page } from "playwright";
import {
  BOTH_ENGINES,
  launchBrowser,
  newSmokePage,
  resizeSmokeViewport,
} from "./lib/browser.js";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { returnToSoloLobby } from "./lib/solo-lobby.js";
// #13: a joined phone shows one controller presentation (invisible arcade regions, hint labels, ☰ MENU pill) in countdown, playing and matchOver.
// #134: the lobby is a phone screen instead — riders, START RACE and one menu on screen in both orientations, no controls, no rotate gate.
const base = process.env.HOME_URL ?? "http://127.0.0.1:4188/";
const results: object[] = [];
await mkdir("artifacts", { recursive: true });
const PHASES = ["countdown", "playing", "matchOver"] as const;

function phaseControls(page: Page, name: string) {
  const notice = (pattern: RegExp, timeout = 20000) =>
    page.waitForFunction(
      (source) =>
        new RegExp(source).test(
          document.querySelector(".online-notice")?.textContent ?? "",
        ),
      pattern.source,
      { timeout },
    );
  const capture = async (phase: string) => {
    await page.screenshot({
      path: `artifacts/mobile-phase-${phase}-${name}.png`,
    });
    return page.evaluate(() =>
      [
        ...document.querySelectorAll(
          ".mobile-play .online-controls>button,.mobile-play>.mobile-control-hints>span,.mobile-play>.mobile-tools-toggle",
        ),
      ].map((e) => {
        const r = e.getBoundingClientRect(),
          s = getComputedStyle(e);
        return {
          tag: e.tagName,
          className: e.className.replace(/\bactive\b/, "").trim(),
          label:
            (e as HTMLElement).dataset.hint ??
            (s.fontSize === "0px" ? "" : e.textContent),
          x: Math.round(r.x),
          y: Math.round(r.y),
          width: Math.round(r.width),
          height: Math.round(r.height),
          display: s.display,
          pointerEvents: s.pointerEvents,
        };
      }),
    );
  };
  const tools = async (open: boolean) => {
    await page.locator(".mobile-tools-toggle").click();
    assert.equal(
      await page.locator(".mobile-tools-open").count(),
      open ? 1 : 0,
    );
  };
  const hintsOpacity = () =>
    page
      .locator(".mobile-control-hints")
      .evaluate((e) => Number(getComputedStyle(e).opacity));
  return { notice, capture, tools, hintsOpacity };
}

async function checkLobby(page: Page, label: string) {
  const onScreen = async (name: string) => {
    const button = page.getByRole("button", { name, exact: true });
    await button.scrollIntoViewIfNeeded();
    const r = (await button.boundingBox())!,
      v = page.viewportSize()!;
    assert.ok(
      r.x >= 0 &&
        r.y >= 0 &&
        r.x + r.width <= v.width + 1 &&
        r.y + r.height <= v.height + 1,
      `${label}: ${name} must be fully on screen: ${JSON.stringify(r)}`,
    );
  };
  await page.locator(".phone-lobby").waitFor();
  assert.equal(
    await page.locator(".mobile-play").count(),
    0,
    `${label}: the lobby is not the controller`,
  );
  assert.equal(
    await page.locator(".mobile-tools-open").count(),
    0,
    `${label}: no lingering tools overlay`,
  );
  assert.equal(
    await page.locator(".mobile-rotate-gate").isVisible(),
    false,
    `${label}: no rotate gate`,
  );
  assert.equal(
    await page.locator(".shared-lobby").isVisible(),
    true,
    `${label}: lobby card`,
  );
  assert.equal(
    await page.locator(".shared-lobby .room-rider").count(),
    6,
    `${label}: riders listed`,
  );
  assert.equal(
    await page.locator(".fui-top-bar-toggle:visible").count(),
    1,
    `${label}: one menu button`,
  );
  // The solo room is full, so its slots offer no Add AI; the shared room layout keeps the rest in reach.
  for (const name of ["START RACE", "Match settings"]) await onScreen(name);
}

type PhaseControls = ReturnType<typeof phaseControls>;

async function checkRacePhases(
  page: Page,
  name: string,
  { notice, capture, tools, hintsOpacity }: PhaseControls,
) {
  const seen: Record<string, unknown> = {};
  await page.getByRole("button", { name: "START RACE", exact: true }).click();
  await notice(/^READY/);
  assert.equal(
    await page.locator(".mobile-tools-open").count(),
    0,
    "countdown closes the tools overlay",
  );
  assert.equal(await hintsOpacity(), 1, "outlines visible during countdown");
  assert.equal(
    await page
      .locator(".mobile-control-hints")
      .evaluate((element) => getComputedStyle(element).animationName),
    "none",
    "outlines remain visible for the whole countdown, without a fade timer",
  );
  seen.countdown = await capture("countdown");
  await notice(/^$/);
  assert.equal(await hintsOpacity(), 0, "outlines disappear as play starts");
  seen.playing = await capture("playing");
  await notice(/MATCH COMPLETE/, 180000);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert.equal(
    await page.locator(".mobile-tools-open").count(),
    1,
    "host matchOver opens the tools overlay",
  );
  assert.equal(
    await page.locator(".online-roster:visible>span").count(),
    6,
    "match results roster reachable behind MENU",
  );
  await page
    .getByRole("button", { name: "REMATCH", exact: true })
    .waitFor({ state: "visible" });
  await page.screenshot({ path: `artifacts/mobile-phase-menu-${name}.png` });
  await tools(false);
  seen.matchOver = await capture("matchOver");
  const noticeStyle = await page.locator(".online-notice").evaluate((e) => {
    const s = getComputedStyle(e);
    return {
      userSelect: s.userSelect,
      webkitUserSelect: s.webkitUserSelect,
      touchAction: s.touchAction,
    };
  });
  assert.deepEqual(
    noticeStyle,
    { userSelect: "none", webkitUserSelect: "none", touchAction: "none" },
    "phase notice is not selectable text",
  );
  return seen;
}

type Engine = (typeof BOTH_ENGINES)[number];

async function checkLobbyRotation(
  page: Page,
  { name, kind }: Engine,
  { tools, notice }: PhaseControls,
) {
  await page.goto(new URL("?solo=1&mute", base).href);
  await page.locator(".mobile-play").waitFor();
  await page.waitForFunction(() =>
    document.querySelector("canvas")?.dataset.renderer?.startsWith("phaser-"),
  );
  await tools(true);
  await returnToSoloLobby(page, kind);
  await notice(/^Choose your rivals/);
  await checkLobby(page, "landscape lobby");
  await page.screenshot({ path: `artifacts/mobile-phase-lobby-${name}.png` });
  await resizeSmokeViewport(page, { width: 390, height: 844 });
  await checkLobby(page, "portrait lobby");
  await page.screenshot({
    path: `artifacts/mobile-phase-lobby-portrait-${name}.png`,
  });
  await resizeSmokeViewport(page, { width: 844, height: 390 });
  await checkLobby(page, "landscape lobby again");
}

async function returnFromRecap(page: Page, { tools, notice }: PhaseControls) {
  await tools(true);
  await page
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await notice(/^Choose your rivals/);
  await checkLobby(page, "lobby after the match");
}

function comparePhaseControls(seen: Record<string, unknown>) {
  assert.equal(
    (seen.countdown as unknown[]).length,
    7,
    "3 zones + 3 labels + MENU pill",
  );
  for (const phase of PHASES)
    assert.deepEqual(
      seen[phase],
      seen.countdown,
      `${phase} controls must match the countdown controls`,
    );
}

async function runPhases(engine: Engine) {
  const { name, kind } = engine;
  await using browser = await launchBrowser(kind, { headless: true });
  const page = await newSmokePage(
    browser,
    {
      viewport: { width: 844, height: 390 },
      isMobile: true,
      hasTouch: true,
    },
    20000,
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
  // One round ends the match, so matchOver is reachable without a long solo run.
  await page.addInitScript(() =>
    localStorage.setItem(
      "fuse-riders-room-settings-v2",
      JSON.stringify({
        version: 1,
        mode: "devices",
        match: "rounds",
        length: 1,
        map: "classic",
        weights: {},
      }),
    ),
  );
  const controls = phaseControls(page, name);
  try {
    await checkLobbyRotation(page, engine, controls);
    const seen = await checkRacePhases(page, name, controls);
    await returnFromRecap(page, controls);
    comparePhaseControls(seen);
    assert.deepEqual(errors, []);
    results.push({
      browser: name,
      passed: true,
      controls: seen.countdown,
      phases: PHASES,
      lobbyScreen: true,
      errors,
    });
    console.log(`PASS ${name} one controller across phases`);
  } catch (error) {
    results.push({
      browser: name,
      passed: false,
      error: String(error),
      errors,
    });
    throw error;
  } finally {
    await writeFile(
      "artifacts/mobile-phase-smoke.json",
      JSON.stringify(results, null, 2),
    );
  }
}

for (const engine of BOTH_ENGINES) await runPhases(engine);
