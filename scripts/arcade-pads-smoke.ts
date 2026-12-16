import type { Page } from "playwright";
import { openPlayOptions } from "./lib/main-menu.js";
import { readyRoom } from "./lib/ready-room.js";
import { openTopMenu } from "./lib/top-menu.js";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import {
  launchSelected,
  browserKind,
  resizeSmokeViewport,
} from "./lib/browser.js";

import { ridersPageUrl } from "./lib/riders-url.js";
const base = ridersPageUrl(process.env.ONLINE_URL ?? "http://localhost:8787/");
const browser = await launchSelected("chromium", { headless: true });
const kind = browserKind("chromium");
await mkdir("artifacts", { recursive: true });
const errors: string[] = [];
const PORTRAIT = { width: 390, height: 844 };
const LANDSCAPE = { width: 844, height: 390 };
const COMPACT_PHONE = { width: 320, height: 568 };
const EXPECT_RESULTS_MS = 90_000;
const CONTROL_WAIT_MS = 20_000;
async function inviteController(host: Page) {
  await host.goto(new URL("?mute", base).href);
  await openPlayOptions(host);
  await host
    .locator(".landing-mode label", {
      has: host.getByRole("radio", { name: "Shared TV", exact: true }),
    })
    .click();
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  const invite = new URL(host.url());
  invite.searchParams.set("mute", "1");
  invite.searchParams.set("benchmark", "1");
  return invite;
}
async function openArcade() {
  const host = await browser.newPage();
  const context = await browser.newContext({
    viewport: PORTRAIT,
    isMobile: true,
    hasTouch: true,
  });
  const phone = await context.newPage();
  for (const page of [host, phone]) {
    page.setDefaultTimeout(CONTROL_WAIT_MS);
    page.on("pageerror", (error) => errors.push(error.message));
  }
  const invite = await inviteController(host);
  return { host, phone, invite };
}

async function recordPadInputs(phone: Page) {
  // Observe the public benchmark input events, without replacing transport or physics.
  await phone.addInitScript(() => {
    const inputs: {
      left: boolean;
      right: boolean;
      bomb: boolean;
      bombAction?: string;
    }[] = [];
    Reflect.set(window, "arcadeInputs", inputs);
    window.addEventListener("fuse-benchmark", (event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.kind === "input") {
        inputs.push(detail);
        if (inputs.length > 200) inputs.shift();
      }
    });
  });
}

async function joinArcade({ host, phone, invite }: Arcade) {
  await recordPadInputs(phone);
  // The room is the join screen: the phone seats itself on arrival, under the name this browser remembers.
  await phone.addInitScript(() =>
    localStorage.setItem("fuse-riders-player-name", "Arcade Rider"),
  );
  await phone.goto(invite.href);
  // The hidden join form is also absent before admission. Wait for both peers to see the actual seat
  // and for the phone's own readiness vote, before adding an opponent and starting the match.
  for (const page of [phone, host])
    await page
      .locator(".room-rider strong")
      .filter({ hasText: "Arcade Rider" })
      .waitFor();
  await phone
    .locator(".room-ready-button:not([hidden])")
    .waitFor({ state: "attached" });
  await host
    .getByRole("button", { name: /^Add AI$/i, exact: true })
    .first()
    .click();
  await readyRoom(host);
  await phone.locator(".mobile-play.controller-only").waitFor();
}

type Arcade = Awaited<ReturnType<typeof openArcade>>;
async function cleanScreenshot(phone: Page, options: { path: string }) {
  if (await phone.locator(".mobile-tools-open").count())
    await phone.locator(".mobile-tools-toggle").click();
  await phone
    .locator(".online-announce.countdown")
    .waitFor({ state: "hidden" });
  await phone.screenshot(options);
}
async function visiblePadBoxes(phone: Page) {
  const boxes = await phone
    .locator(".online-controls > button")
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const r = button.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    );
  const [left, bomb, right] = boxes;
  assert.ok(left && bomb && right);
  const v = phone.viewportSize()!;
  for (const r of boxes)
    assert.ok(
      r.x >= 0 &&
        r.y >= 0 &&
        r.x + r.w <= v.width + 1 &&
        r.y + r.h <= v.height + 1,
    );
  return { left, bomb, right };
}
async function layout(
  phone: Page,
  orientation: "portrait" | "landscape",
  side: "left" | "right" = "right",
) {
  const portrait = orientation === "portrait";
  const { left, bomb, right } = await visiblePadBoxes(phone);
  assert.ok(left.x < right.x, "left arrow always precedes right arrow");
  if (portrait) {
    assert.ok(bomb.y < left.y && Math.abs(left.y - right.y) < 1);
    assert.ok(
      Math.abs(bomb.h - left.h) < 2 && Math.abs(bomb.w - left.w * 2) < 5,
    );
  } else {
    assert.ok(Math.abs(bomb.y - left.y) < 1 && Math.abs(bomb.h - left.h) < 1);
    assert.ok(Math.abs(bomb.w - left.w * 2) < 5);
    assert.ok(side === "left" ? bomb.x < left.x : bomb.x > right.x);
  }
  assert.equal(await phone.locator(".online-arena").isVisible(), false);
}
async function checkPadArt(phone: Page) {
  // The real controller uses the same themed SVG assets as the arena, with a matching caption.

  await waitForPadArt(phone);
  await cleanScreenshot(phone, {
    path: `artifacts/arcade-portrait-${kind}.png`,
  });
  await resizeSmokeViewport(phone, LANDSCAPE);
  await layout(phone, "landscape");
  await cleanScreenshot(phone, {
    path: `artifacts/arcade-landscape-right-${kind}.png`,
  });
}

// Synthetic simultaneous PointerEvents exercise the real DOM bindings on both engines.
// They do not claim physical multi-touch or browser pointer-capture fidelity.
async function multiTouch(phone: Page) {
  const left = phone.locator(".pad-left"),
    bomb = phone.locator(".pad-bomb");
  await left.dispatchEvent("pointerdown", {
    pointerId: 71,
    pointerType: "touch",
    button: 0,
    buttons: 1,
  });
  await bomb.dispatchEvent("pointerdown", {
    pointerId: 72,
    pointerType: "touch",
    button: 0,
    buttons: 1,
  });
  assert.equal(await phone.locator(".online-controls > .active").count(), 2);
  await bomb.dispatchEvent("pointercancel", {
    pointerId: 72,
    pointerType: "touch",
    buttons: 0,
  });
  assert.equal(await phone.locator(".pad-left.active").count(), 1);
  await left.dispatchEvent("pointerup", {
    pointerId: 71,
    pointerType: "touch",
    buttons: 0,
  });
  assert.equal(await phone.locator(".online-controls > .active").count(), 0);
}
async function checkOverlayBounds(phone: Page) {
  const menuBounds = await phone.locator(".online-header").boundingBox();
  const padBounds = await phone.locator(".online-controls").boundingBox();
  assert.ok(
    menuBounds &&
      padBounds &&
      menuBounds.y >= padBounds.y &&
      menuBounds.y < padBounds.y + padBounds.height,
    "menu overlays pads",
  );
  assert.equal(
    await phone
      .locator(".online-header")
      .evaluate((e) => e.scrollHeight > e.clientHeight + 1),
    false,
    "landscape menu fits without the old scrolling strip",
  );
}

async function checkHeaderFit(phone: Page) {
  const header = phone.locator(".online-header");
  assert.ok(
    await header.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
    "landscape controller header fits horizontally",
  );
  const account = header.locator(".fui-top-bar-account");
  assert.ok(
    await account.evaluate(
      (button) =>
        button.clientWidth >= 44 &&
        button.scrollWidth <= button.clientWidth + 1,
    ),
    "the controller account shortcut fits its label and touch target",
  );
}

async function checkTVOnlyElements(phone: Page) {
  for (const selector of [
    ".online-roster",
    ".online-announce",
    ".online-notice",
    ".online-feed",
    ".online-round",
  ])
    assert.equal(
      await phone.locator(selector).first().isVisible(),
      false,
      `${selector} belongs on TV`,
    );
  assert.equal(
    await phone.locator(".rider-round-controls").isVisible(),
    false,
    "countdown guidance yields to the open controller menu",
  );
}

async function checkPadMenu(phone: Page) {
  await phone.locator(".mobile-tools-toggle").click();
  await checkOverlayBounds(phone);
  await checkHeaderFit(phone);
  await checkTVOnlyElements(phone);
  await phone.screenshot({
    path: `artifacts/arcade-landscape-menu-${kind}.png`,
  });
}

async function checkSidePicker(phone: Page) {
  const sidePicker = phone.getByLabel("Landscape bomb side");
  await sidePicker.scrollIntoViewIfNeeded();
  const labelFits = await sidePicker.evaluate((element) => {
    const select = element as HTMLSelectElement;
    const style = getComputedStyle(select);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d")!;
    context.font = style.font;
    // Reserve room for native select chrome as well as CSS padding.
    return (
      select.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight) -
        32 >=
      context.measureText("Right").width
    );
  });
  assert.equal(
    labelFits,
    true,
    "collapsed side picker has room for Right and native arrow",
  );
}

async function selectLeftSide(phone: Page) {
  await openTopMenu(phone);
  await phone
    .getByRole("button", { name: "Player options", exact: true })
    .click();
  await checkSidePicker(phone);
  await phone.screenshot({
    path: `artifacts/arcade-landscape-settings-${kind}.png`,
  });
  await phone.getByLabel("Landscape bomb side").selectOption("left");
  await phone.getByRole("button", { name: "Back", exact: true }).click();
  await phone.keyboard.press("Escape");
  if (await phone.locator(".mobile-tools-open").count())
    await phone.locator(".mobile-tools-toggle").click();
  await layout(phone, "landscape", "left");
  await multiTouch(phone);
  await cleanScreenshot(phone, {
    path: `artifacts/arcade-landscape-left-${kind}.png`,
  });
}

async function checkTurnToPortrait(phone: Page) {
  await phone.locator(".pad-bomb").dispatchEvent("pointerdown", {
    pointerId: 73,
    pointerType: "touch",
    button: 0,
    buttons: 1,
  });
  await resizeSmokeViewport(phone, COMPACT_PHONE);
  await phone.waitForFunction(
    () => !document.querySelector(".online-controls > .active"),
  );
  await layout(phone, "portrait", "left");
  const actions = await phone.evaluate(
    () => Reflect.get(window, "arcadeInputs") as { bombAction?: string }[],
  );
  assert.equal(
    actions.at(-1)?.bombAction,
    "cancel",
    "rotation cancels rather than fires held bomb",
  );
}

async function checkRotation(phone: Page) {
  await checkTurnToPortrait(phone);
  await cleanScreenshot(phone, {
    path: `artifacts/arcade-small-portrait-${kind}.png`,
  });
  await resizeSmokeViewport(phone, LANDSCAPE);
  await layout(phone, "landscape", "left");
  await phone.reload();
  // A refresh recovers from a peer; the layout preference is local, never room state.
  await phone.locator(".mobile-play.controller-only").waitFor();
  await layout(phone, "landscape", "left");
}

async function checkResults({ host, phone }: Arcade) {
  await host
    .getByRole("dialog", { name: "Match results", exact: true })
    .waitFor({ state: "visible", timeout: EXPECT_RESULTS_MS });
  await phone.waitForFunction(
    () =>
      document
        .querySelector(".mobile-tools-toggle")
        ?.getAttribute("aria-expanded") === "false",
  );
  assert.equal(
    await phone.locator(".game-dialog[open]").count(),
    0,
    "TV results do not pop up on controller",
  );
  assert.equal(await phone.locator(".online-roster").isVisible(), false);
}

try {
  const arcade = await openArcade();
  await joinArcade(arcade);
  await checkPadArt(arcade.phone);
  await multiTouch(arcade.phone);
  await checkPadMenu(arcade.phone);
  await selectLeftSide(arcade.phone);
  await checkRotation(arcade.phone);
  await checkResults(arcade);
  assert.deepEqual(errors, []);
  console.log(
    `PASS Arcade Pads (${kind}): real shared room, both orientations/sides, settings, reload, cancellation and multi-touch bindings`,
  );
} finally {
  await browser.close();
}

async function waitForPadArt(phone: Page) {
  const fire = phone.locator(".pad-bomb");
  await phone.waitForFunction(() => {
    const button = document.querySelector<HTMLElement>(".pad-bomb");
    return (
      button?.dataset.weapon === "BOMB" &&
      getComputedStyle(button, "::before").backgroundImage.includes(
        "/themes/neon-pixel/bomb.svg",
      )
    );
  });
  assert.match((await fire.getAttribute("aria-label")) ?? "", /^BOMB:/);
  await layout(phone, "portrait");
}
