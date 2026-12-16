import { openPlayOptions } from "./lib/main-menu.js";
import type { Page, Browser } from "playwright";
import { BOTH_ENGINES, launchBrowser, newSmokePage } from "./lib/browser.js";
import { POWERUP_GUIDE } from "../games/fuse-riders/src/client/powerup-guide.js"; // count the guide against its source, not a literal that rots with the next pickup
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { smokeTimeout } from "./smoke-timeout.js";
import { checkDialogs, inside } from "./lib/riders-mobile-dialogs.js";
import { ridersPageUrl } from "./lib/riders-url.js";
const home = new URL(
  ridersPageUrl(process.env.HOME_URL ?? "http://127.0.0.1:4188/"),
);
home.searchParams.set("mute", "");
const base = home.href;
const results: object[] = [];

async function saveReport() {
  await writeFile(
    "artifacts/home-mobile-smoke.json",
    JSON.stringify(results, null, 2),
  );
}

await mkdir("artifacts", { recursive: true });

// A retried sprite XHR in WebKit can report a same-origin access-control error.
function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => {
    if (!/access control checks/.test(e.message))
      errors.push(e.stack ?? e.message);
  });
  return errors;
}

// The landing's attract scene and the room's arena each draw through Phaser onto their own canvas.
async function ready(page: Page) {
  await page.waitForFunction(() =>
    [...document.querySelectorAll("canvas")].some((canvas) =>
      canvas.dataset.renderer?.startsWith("phaser-"),
    ),
  );
}
async function frames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let count = 0;
        const next = () => {
          if (++count === 12) resolve();
          else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      }),
  );
}
async function rapidNavigation(browser: Browser, browserName: string) {
  await using page = await newSmokePage(
    browser,
    {
      viewport: { width: 320, height: 568 },
    },
    20000,
  );
  const errors = pageErrors(page);
  let delayed = 0,
    cancelled = 0;
  page.on("requestfailed", (r) => {
    if (r.resourceType() === "xhr") cancelled++;
  });
  await page.route("**/themes/**", async (route) => {
    if (route.request().resourceType() === "xhr") {
      delayed++;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    await route.continue().catch(() => {});
  });
  try {
    const pending = page.waitForRequest(
      (r) =>
        r.resourceType() === "xhr" &&
        new URL(r.url()).pathname.includes("/themes/"),
    );
    await page.goto(base);
    await pending;
    await openPlayOptions(page);
    await page
      .getByRole("button", { name: "Single player", exact: true })
      .click();
    await page.locator(".online-controls").waitFor({ state: "visible" });
    await page.reload();
    await ready(page);
    assert.ok(delayed > 0, "must exercise pending preloads");
    assert.deepEqual(errors, []);
    results.push({
      browser: browserName,
      case: "rapid-navigation-with-pending-XHR",
      passed: true,
      delayed,
      cancelled,
    });
    console.log(`PASS ${browserName} rapid navigation`);
  } catch (error) {
    results.push({
      browser: browserName,
      case: "rapid-navigation-with-pending-XHR",
      passed: false,
      error: String(error),
      errors,
      delayed,
      cancelled,
    });
    throw error;
  } finally {
    await saveReport();
  }
}

async function visitLanding(page: Page) {
  await page.goto(base);
  await ready(page);
  await page.waitForFunction(
    () =>
      Number(
        document
          .querySelector(".fui-main-menu")
          ?.getAttribute("data-attract-tick"),
      ) > 2,
  );
}

async function checkLanding(page: Page) {
  await visitLanding(page);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
    "landing horizontal overflow",
  );
  // The landing clips overflow, so a crowded top bar hides controls instead of scrolling: each must be fully on screen.
  for (const control of [
    ".landing-brand",
    ".landing-top .fui-top-bar-sound",
    ".landing-top .fui-top-bar-account",
    ".landing-top .fui-top-bar-toggle",
  ])
    await inside(page, page.locator(control));
}

async function checkGuide(page: Page) {
  await page.getByRole("button", { name: "How to play", exact: true }).click();
  const guide = page.getByRole("region", { name: "POWER-UPS" });
  assert.equal(
    await guide.getByRole("listitem").count(),
    POWERUP_GUIDE.length,
    "power-up guide lists every pickup",
  );
  await guide.getByText("blocks one crash", { exact: false }).waitFor(); // the landing guide is the only place descriptions render; the TV legend is names alone
  await guide.getByText("STAR", { exact: true }).scrollIntoViewIfNeeded();
  await page.waitForFunction(
    () =>
      [
        ...document.querySelectorAll<HTMLImageElement>(".landing-powerups img"),
      ].every((image) => image.complete && image.naturalWidth > 0),
    undefined,
    { timeout: smokeTimeout(10000) },
  );
  await page.keyboard.press("Escape");
  await page.evaluate(() => scrollTo(0, 0));
}

async function pausedTick(page: Page) {
  await frames(page);
  const paused = await page
    .locator(".fui-main-menu")
    .getAttribute("data-attract-tick");
  await frames(page);
  assert.equal(
    await page.locator(".fui-main-menu").getAttribute("data-attract-tick"),
    paused,
  );
  return paused;
}

async function checkAttract(page: Page) {
  await page.getByRole("button", { name: /PAUSE BACKGROUND/i }).click();
  const paused = await pausedTick(page);
  await page.getByRole("button", { name: /PLAY BACKGROUND/i }).click();
  await page.waitForFunction(
    (t) =>
      document
        .querySelector(".fui-main-menu")
        ?.getAttribute("data-attract-tick") !== t,
    paused,
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: /PLAY BACKGROUND/i }).waitFor();
  await pausedTick(page);
}

async function startSolo(page: Page, tag: string) {
  await page.screenshot({ path: `artifacts/home-${tag}.png` });
  await openPlayOptions(page);
  await page
    .getByRole("button", { name: "Single player", exact: true })
    .click();
  await page
    .locator(".online-roster")
    .getByText("You", { exact: false })
    .waitFor({ state: "attached" });
  assert.equal(await page.locator(".online-roster>span").count(), 6);
  assert.equal(
    await page
      .getByRole("button", { name: /Remove AI/, includeHidden: true })
      .count(),
    5,
  );
  await page.locator(".online-controls").waitFor({ state: "visible" });
  await ready(page);
  const powerHud = page.locator(".online-power-status");
  await powerHud.waitFor({ state: "visible" });
  assert.match(await powerHud.innerText(), /^◆ \d+$/);
  await inside(page, powerHud);
  await page.screenshot({ path: `artifacts/power-${tag}.png` });
  // Avoid spontaneous end-of-match recaps while reviewing modal layouts.
  if (await page.locator(".mobile-tools-toggle").isVisible())
    await page.locator(".mobile-tools-toggle").click();
  await page
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await powerHud.waitFor({ state: "hidden" });
}

async function checkReload(page: Page) {
  await page.reload();
  await page.locator(".online-controls").waitFor({ state: "visible" });
  await ready(page);
  assert.equal(await page.locator(".online-roster>span").count(), 6);
  const solo = new URL(base);
  solo.searchParams.set("solo", "1");
  solo.searchParams.set("display", "1");
  await page.goto(solo.href);
  await page.locator(".online-controls").waitFor({ state: "visible" });
  await ready(page);
  assert.equal(await page.locator(".online-arena").isVisible(), true);
  assert.equal(await page.evaluate(() => Reflect.get(window, "__rtcCount")), 0);
}

async function trackNetwork(page: Page) {
  const api: string[] = [];
  let sockets = 0,
    rtcTotal = 0;
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/"))
      api.push(new URL(r.url()).pathname);
  });
  page.on("websocket", () => sockets++);
  await page.addInitScript("window.__name = value => value");
  await page.exposeFunction("recordRtcConstruction", () => {
    rtcTotal++;
  });
  await page.addInitScript(() => {
    let rtc = 0;
    const original = window.RTCPeerConnection;
    window.RTCPeerConnection = new Proxy(original, {
      construct(target, args) {
        rtc++;
        void Reflect.get(window, "recordRtcConstruction")();
        return Reflect.construct(target, args);
      },
    });
    Object.defineProperty(window, "__rtcCount", { get: () => rtc });
  });
  return {
    api,
    get sockets() {
      return sockets;
    },
    verifyOffline() {
      assert.equal(rtcTotal, 0);
      assert.deepEqual(api, []);
      assert.equal(sockets, 0);
    },
  };
}

async function checkViewport(
  browser: Browser,
  browserName: string,
  viewport: { width: number; height: number },
) {
  await using page = await newSmokePage(
    browser,
    {
      viewport,
      isMobile: true,
      hasTouch: true,
    },
    20000,
  );
  const errors = pageErrors(page);
  const network = await trackNetwork(page);
  const tag = `${browserName}-${viewport.width}x${viewport.height}`;
  try {
    await checkLanding(page);
    await checkGuide(page);
    await checkAttract(page);
    await startSolo(page, tag);
    await checkDialogs(page, tag);
    await checkReload(page);
    network.verifyOffline();
    assert.deepEqual(errors, []);
    results.push({
      browser: browserName,
      viewport,
      passed: true,
      network: { apiCalls: 0, webSockets: 0, rtcConstructors: 0 },
    });
    console.log(`PASS ${tag}`);
  } catch (error) {
    await page.screenshot({ path: `artifacts/home-failure-${tag}.png` });
    results.push({
      browser: browserName,
      viewport,
      passed: false,
      error: String(error),
      errors,
      api: network.api,
      sockets: network.sockets,
    });
    throw error;
  } finally {
    await saveReport();
  }
}

for (const { name: browserName, kind } of BOTH_ENGINES) {
  await using browser = await launchBrowser(kind, { headless: true });
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await checkViewport(browser, browserName, viewport);
  }
  await rapidNavigation(browser, browserName);
}
