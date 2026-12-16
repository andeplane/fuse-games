import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";

async function maps(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const zoom = (percent: number) =>
    page
      .locator(".birds-zoom")
      .filter({ hasText: new RegExp(`^${percent}%$`) })
      .waitFor();
  await button("FULL MAP").click();
  await zoom(100);
  await button("Zoom in").click();
  await zoom(140);
  await button("Zoom out").click();
  await zoom(100);
  const board = page.locator(".birds-board canvas");
  await board.hover();
  await page.mouse.wheel(0, -230);
  await page.waitForFunction(
    () =>
      Number.parseInt(
        document.querySelector(".birds-zoom")?.textContent ?? "",
        10,
      ) > 100,
  );
  await button("FULL MAP").click();
  await zoom(100);
}

async function selectAndCancel(page: Page) {
  const board = page.locator(".birds-board canvas");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const pellet = button("Pebble, unlimited ammunition");
  const cluster = button("Scatter Bomb, 3 shots remaining");
  await cluster.click();
  assert.equal(await cluster.getAttribute("aria-pressed"), "true");
  assert.equal(await pellet.getAttribute("aria-pressed"), "false");
  await pellet.click();
  assert.equal(await cluster.getAttribute("aria-pressed"), "false");
  assert.equal(await pellet.getAttribute("aria-pressed"), "true");
  await board.focus();
  await page.keyboard.press("i");
  await page.locator('canvas[data-gesture="keyboard-aim"]').waitFor();
  await page.keyboard.press("Escape");
  await page.locator('canvas[data-gesture="idle"]').waitFor();
  assert.equal(await page.locator(".fui-top-bar-menu[open]").count(), 0);
  assert.equal(
    await page.locator(".birds-room").getAttribute("data-turn"),
    "1",
  );
}

async function training(page: Page, base: string) {
  await page.goto(base + "fuse-birds/?mute");
  await openPlayOptions(page);
  await page
    .getByRole("button", { name: "Target Practice", exact: true })
    .click();
  await page.locator('canvas[data-ready="true"]').waitFor({ timeout: 60_000 });
  await maps(page);
  await selectAndCancel(page);
  await page.getByRole("button", { name: "NEW MAP", exact: true }).click();
  await page
    .locator('.birds-room[data-turn="1"][data-phase="aiming"]')
    .waitFor();
  await page.locator('canvas[data-ready="true"]').waitFor();
  assert.equal(await page.locator(".birds-player").count(), 1);
}

// A real interrupted drag must not commit a shot when the operating system
// cancels a touch. The render slice does not use a network clock.
async function cancelTouch(page: Page) {
  const session = await page.context().newCDPSession(page);
  const canvas = page.locator("#arena");
  const box = await canvas.boundingBox();
  assert.ok(box);
  const events = await canvas.evaluateHandle((node) => {
    const observed: string[] = [];
    for (const name of ["pointerdown", "pointermove", "pointercancel"]) {
      node.addEventListener(name, () => observed.push(name), { once: true });
    }
    return observed;
  });
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  try {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x, y }],
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: x - 60, y: y + 10 }],
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchCancel",
      touchPoints: [],
    });
    assert.deepEqual(await events.jsonValue(), [
      "pointerdown",
      "pointermove",
      "pointercancel",
    ]);
  } finally {
    await events.dispose();
    await session.detach();
  }
}

async function preserveTurn(page: Page) {
  const status = page.locator("#status");
  await page.locator("#scatter").click();
  assert.equal(
    await page.locator("#pebble").getAttribute("aria-pressed"),
    "false",
  );
  await cancelTouch(page);
  const before = await status.textContent();
  await page.waitForFunction(
    (last) => document.querySelector("#status")?.textContent !== last,
    before,
  );
  assert.match(await status.innerText(), /^SKYE · aiming/);
  await page.locator("#pebble").click();
  assert.equal(
    await page.locator("#scatter").getAttribute("aria-pressed"),
    "false",
  );
}

async function trainingTurn(page: Page, base: string) {
  await page.goto(base + "games/fuse-birds/render-slice.html?mute");
  const turn = (name: string) =>
    page
      .locator("#status")
      .filter({ hasText: name + " · aiming" })
      .waitFor();
  await turn("SKYE");
  await page.locator('canvas[data-ready="true"]').waitFor();
  await preserveTurn(page);
  await page.locator("#pass").click();
  await turn("EMBER");
  await page.locator("#reset").click();
  await turn("SKYE");
}

async function inviteGuest(host: Page, guest: Page, base: string) {
  await host.goto(base + "fuse-birds/?mute");
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room" }).click();
  await takeHostSeat(host, "SKYE");
  const code = new URL(host.url()).searchParams.get("room");
  assert.ok(code);
  await guest.goto(base + "fuse-birds/?mute");
  await openPlayOptions(guest, "join");
  const input = guest.getByLabel("Room code", { exact: true });
  await input.fill("?");
  await input.press("Enter");
  await guest.getByText("Enter a valid room code.", { exact: true }).waitFor();
  await input.fill(code.toLowerCase());
  await input.press("Enter");
  await takeHostSeat(guest, "EMBER");
  await host.locator(".fui-room-players").getByText("EMBER").waitFor();
  assert.equal(new URL(guest.url()).searchParams.get("room"), code);
  await guest
    .getByRole("button", { name: "Sit here", exact: true })
    .first()
    .click();
  await host.locator(".fui-slot-occupant").nth(2).getByText("EMBER").waitFor();
  return code;
}

async function openDisplay(host: Page, code: string) {
  await host.getByRole("checkbox", { name: /^Shared TV/ }).check();
  const [screen] = await Promise.all([
    host.context().waitForEvent("page"),
    host.getByRole("button", { name: "OPEN TV SCREEN", exact: true }).click(),
  ]);
  try {
    await screen.locator(".fui-room-players").getByText("EMBER").waitFor();
    const params = new URL(screen.url()).searchParams;
    assert.equal(params.get("room"), code);
    assert.equal(params.get("display"), "1");
    assert.ok(params.has("mute"));
  } finally {
    await screen.close();
  }
}

async function checkBrowser(browser: Browser, base: string) {
  const errors: string[] = [];
  async function openPage() {
    const page = await browser.newPage({
      hasTouch: true,
      viewport: { width: 1400, height: 900 },
    });
    page.on("pageerror", (e) => errors.push(e.message));
    const save = await startGameCoverage(page, { gameId: "fuse-birds" });
    return { page, save };
  }
  const host = await openPage();
  for (const scenario of [training, trainingTurn]) {
    const { page, save } = await openPage();
    await scenario(page, base);
    await save();
    await page.goto("about:blank");
  }
  const guest = await openPage();
  const code = await inviteGuest(host.page, guest.page, base);
  await openDisplay(host.page, code);
  assert.deepEqual(errors, []);
  await Promise.all([host.save(), guest.save()]);
}

const base = process.env.ONLINE_URL;
if (!base || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(base))
  throw new Error("Expected a local service URL");
const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  await checkBrowser(browser, base);
} finally {
  await browser.close();
}
