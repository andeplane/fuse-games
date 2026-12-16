import type { Page } from "playwright";
import {
  BOTH_ENGINES,
  launchBrowser,
  newSmokePage,
  resizeSmokeViewport,
} from "./lib/browser.js";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { smokeTimeout } from "./smoke-timeout.js";
import { returnToSoloLobby } from "./lib/solo-lobby.js";
import { observePhaseChanges, checkPadHolds } from "./lib/mobile-pad-holds.js";

const base = process.env.HOME_URL ?? "http://127.0.0.1:4188/";
const results: object[] = [];
await mkdir("artifacts", { recursive: true });
// A solo round can end while the hints fade: the recap that ends matchOver opens the tools overlay (pointer-events:none on the pads) and a phase
// change clears held input. Close the overlay and retry the press instead of racing the round clock.
const press = async (page: Page, { x, y }: { x: number; y: number }) => {
  for (let attempt = 0; attempt < 6; attempt++) {
    if (await page.locator(".mobile-tools-open").count())
      await page.locator(".mobile-tools-toggle").click();
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (
      await page
        .locator(".online-controls button")
        .first()
        .evaluate((e: Element) => e.classList.contains("active"))
    )
      return;
    await page.mouse.up();
    await page.waitForTimeout(400);
  }
  assert.fail("the left pad never registered a press");
};

type Engine = (typeof BOTH_ENGINES)[number];

async function startLandscapeRace(page: Page, { name, kind }: Engine) {
  /* The rider is left riding while the touch zones are probed: the classic board has nothing for it to crash into. */ await page.addInitScript(
    () => {
      if (!localStorage.getItem("fuse-riders-room-settings-v2"))
        localStorage.setItem(
          "fuse-riders-room-settings-v2",
          JSON.stringify({
            version: 1,
            mode: "devices",
            match: "rounds",
            length: 5,
            map: "classic",
            weights: { power: 1 },
          }),
        );
    },
  );
  await observePhaseChanges(page);
  await page.goto(new URL("?solo=1&benchmark=1&mute", base).href);
  await page.locator(".mobile-play.mobile-portrait").waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLCanvasElement>(".online-arena")?.dataset
        .arenaOrientation === "portrait",
  );
  await page.locator(".mobile-tools-toggle").click();
  await page.screenshot({
    path: `artifacts/mobile-portrait-tools-${name}.png`,
  });
  await returnToSoloLobby(page, kind);
  await page.locator(".phone-lobby").waitFor();
  await page.screenshot({
    path: `artifacts/mobile-portrait-lobby-${name}.png`,
  });
  await page.getByRole("button", { name: "START RACE", exact: true }).click();
  await page.locator(".mobile-play.mobile-portrait").waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLCanvasElement>(".online-arena")?.dataset
        .arenaOrientation === "portrait",
  );
  await page
    .locator(".mobile-tools-open")
    .waitFor({ state: "detached" })
    .catch(() => assert.fail("starting a race closes the tools overlay"));
  await resizeSmokeViewport(page, { width: 844, height: 390 });
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLCanvasElement>(".online-arena")?.dataset
        .arenaOrientation === "landscape",
  );
  await page.waitForFunction(() =>
    document.querySelector("canvas")?.dataset.renderer?.startsWith("phaser-"),
  );
}

async function checkTouchLayout(page: Page, name: Engine["name"]) {
  assert.equal(await page.locator(".mobile-control-hints").isVisible(), true);
  const bounds = await page
    .locator(".online-controls button")
    .evaluateAll((buttons) =>
      buttons.map((b) => {
        const r = b.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    );
  const [left, bomb, right] = bounds;
  assert.ok(left && bomb && right);
  assert.ok(left.x < right.x && right.x < bomb.x);
  assert.ok(Math.abs(bomb.width - left.width * 2) < 5);
  assert.deepEqual(bounds, [
    { x: 0, y: 0, width: 211, height: 390 },
    { x: 422, y: 0, width: 422, height: 390 },
    { x: 211, y: 0, width: 211, height: 390 },
  ]);
  for (const r of bounds) {
    assert.equal(r.y, 0);
    assert.equal(r.height, 390);
    assert.ok(r.x >= 0 && r.x + r.width <= 844);
  }
  const hints = await page
    .locator(".mobile-control-hints > span")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const icon = getComputedStyle(element, "::before");
        return {
          x: box.x,
          y: box.y,
          width: box.width,
          height: box.height,
          border: style.borderTopColor,
          background: style.backgroundColor,
          content: icon.content,
          image: icon.backgroundImage,
        };
      }),
    );
  for (const [index, hint] of hints.entries()) {
    const region = bounds[index]!;
    assert.deepEqual(
      { x: hint.x, y: hint.y, width: hint.width, height: hint.height },
      {
        x: region.x + 4,
        y: region.y + 4,
        width: region.width - 8,
        height: region.height - 8,
      },
      "white outline follows its actual touch region",
    );
    assert.equal(hint.border, "rgb(255, 255, 255)");
    assert.equal(hint.background, "rgba(0, 0, 0, 0)");
    assert.equal(hint.content, '""', "hints show icons instead of text");
    assert.match(hint.image, /data:image\/svg\+xml/);
  }
  assert.equal(
    await page.locator(".online-announce.countdown .announce-hint").isVisible(),
    false,
    "the outlined regions replace the phone's text instructions",
  );
  await page.screenshot({
    path: `artifacts/mobile-control-outlines-${name}.png`,
  });
  const fit = await page
    .locator(".online-arena")
    .evaluate((canvas) => getComputedStyle(canvas).objectFit);
  assert.equal(fit, "contain");
  return { bounds, left, fit };
}

type TouchLayout = Awaited<ReturnType<typeof checkTouchLayout>>;

async function checkTextSelection(page: Page, name: Engine["name"]) {
  assert.equal(
    await page.evaluate(() => {
      const hints = document.querySelector(".mobile-control-hints")!,
        selection = document.getSelection();
      selection?.selectAllChildren(hints);
      const text = selection?.toString() ?? "";
      selection?.removeAllRanges();
      return text + hints.textContent;
    }),
    "",
    "hint labels must not be selectable text nodes",
  );
  // Desktop engines drop the iOS-only -webkit-touch-callout declaration, so read the selectors carrying it from the served stylesheets.
  const calloutSelectors = await page.evaluate(
    async () =>
      (
        await Promise.all(
          [...document.styleSheets].flatMap((sheet) =>
            sheet.href ? [fetch(sheet.href).then((r) => r.text())] : [],
          ),
        )
      )
        .join("\n")
        .match(/[^{}]+\{[^{}]*-webkit-touch-callout:\s*none[^{}]*\}/g)
        ?.flatMap((rule) =>
          rule
            .slice(0, rule.indexOf("{"))
            .split(",")
            .map((sel) => sel.trim()),
        ) ?? [],
  );
  const noSelect = await page
    .locator(
      ".online-controls>button,.mobile-control-hints span,.mobile-tools-toggle,.online-notice",
    )
    .evaluateAll(
      (elements, selectors) =>
        elements.map((e) => {
          const s = getComputedStyle(e);
          return {
            userSelect: s.userSelect,
            webkitUserSelect: s.webkitUserSelect,
            touchAction: s.touchAction,
            touchCallout: selectors.some((sel) => e.matches(sel))
              ? "none"
              : "missing",
          };
        }),
      calloutSelectors,
    );
  assert.equal(noSelect.length, 8);
  for (const style of noSelect)
    assert.deepEqual(style, {
      userSelect: "none",
      webkitUserSelect: "none",
      touchAction: "none",
      touchCallout: "none",
    });
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".mobile-control-hints")!)
        .opacity === "0",
  );
  await page.screenshot({
    path: `artifacts/mobile-landscape-faded-${name}.png`,
  });
  return noSelect;
}

async function checkRotationRelease(page: Page, left: TouchLayout["left"]) {
  await press(page, {
    x: left.x + left.width / 2,
    y: left.y + left.height / 2,
  });
  await resizeSmokeViewport(page, { width: 390, height: 844 });
  await page.locator(".mobile-play.mobile-portrait").waitFor();
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLCanvasElement>(".online-arena")?.dataset
        .arenaOrientation === "portrait",
  );
  assert.equal(await page.locator(".online-controls button.active").count(), 0);
  await page.mouse.up();
}

// The tools overlay closes by design whenever a solo round enters countdown/play (mobile-play-layout.ts), which can
// happen between opening it and clicking a button inside it; reopen and retry instead of racing the round clock.
// A bar action is one more step in: the bar is inside the tools overlay, and its actions are in its Game menu.
async function clickInTools(page: Page, name: string, inBar = false) {
  for (let attempt = 0; attempt < 6; attempt++) {
    // A Game menu left open by an attempt the round interrupted is modal, and would swallow the next one.
    if (await page.locator(".fui-top-bar-menu[open]").count())
      await page.keyboard.press("Escape");
    if (!(await page.locator(".mobile-tools-open").count()))
      await page.locator(".mobile-tools-toggle").click();
    try {
      if (inBar)
        await page
          .locator(".fui-top-bar-toggle")
          .click({ timeout: smokeTimeout(2500) });
      await page
        .getByRole("button", { name, exact: true })
        .click({ timeout: smokeTimeout(2500) });
      return;
    } catch {
      /* overlay closed under us; reopen */
    }
  }
  throw new Error(`${name} never became clickable inside the tools overlay`);
}

async function checkPadPreferenceAndLobby(page: Page, name: Engine["name"]) {
  // The shared layout preference is reachable in arena play as well as TV controller mode.
  await clickInTools(page, "Player options", true);
  await page.getByLabel("Landscape bomb side").selectOption("left");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.keyboard.press("Escape");
  if (await page.locator(".mobile-tools-open").count())
    await page.locator(".mobile-tools-toggle").click();
  await resizeSmokeViewport(page, { width: 844, height: 390 });
  const swapped = await page
    .locator(".online-controls > button")
    .evaluateAll((buttons) =>
      buttons.map((button) => button.getBoundingClientRect().x),
    );
  assert.ok(swapped[1]! < swapped[0]! && swapped[0]! < swapped[2]!);
  assert.equal(
    await page.evaluate(() =>
      localStorage.getItem("fuse-riders-controller-bomb-side"),
    ),
    "left",
  );
  await page.screenshot({ path: `artifacts/mobile-pads-left-${name}.png` });
  await resizeSmokeViewport(page, { width: 390, height: 844 });
  // Identity controls live beside READY in the lobby, not in the header.
  const avatarButton = page.getByRole("button", {
    name: "AVATAR",
    exact: true,
  });
  assert.equal(
    await avatarButton.isVisible(),
    false,
    "avatars are a lobby choice, not a mid-round one",
  );
  await clickInTools(page, "BACK TO LOBBY");
  await page.waitForFunction(() =>
    document
      .querySelector(".online-notice")
      ?.textContent?.startsWith("Choose your rivals"),
  );
  await page.locator(".phone-lobby").waitFor();
  assert.equal(
    await page.locator(".mobile-play").count(),
    0,
    "the lobby is a phone screen, not the controller (#134)",
  );
  assert.equal(
    await page.locator(".mobile-rotate-gate").isVisible(),
    false,
    "no rotate gate in the lobby",
  );
  assert.equal(
    await avatarButton.isVisible(),
    true,
    "the lobby offers the avatar button again",
  );
}

async function runLandscape(engine: Engine) {
  const { name, kind } = engine;
  await using browser = await launchBrowser(kind, { headless: true });
  const page = await newSmokePage(
    browser,
    {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    },
    15000,
  );
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.stack ?? e.message));
  try {
    await startLandscapeRace(page, engine);
    const { bounds, left, fit } = await checkTouchLayout(page, name);
    await checkPadHolds(page, name, bounds);
    const noSelect = await checkTextSelection(page, name);
    await checkRotationRelease(page, left);
    await checkPadPreferenceAndLobby(page, name);
    assert.deepEqual(errors, []);
    results.push({
      browser: name,
      passed: true,
      portraitGate: true,
      pads: bounds,
      objectFit: fit,
      longPressNoSelect: noSelect,
      hintsFaded: true,
      rotationCancelledHeldInput: true,
      lobbyScreen: true,
      errors,
    });
    console.log(`PASS ${name} mobile landscape`);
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
      "artifacts/mobile-landscape-smoke.json",
      JSON.stringify(results, null, 2),
    );
  }
}

for (const engine of BOTH_ENGINES) await runLandscape(engine);
