import { openPlayOptions, takeHostSeat } from "./lib/main-menu.js";
import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const base = process.argv[2] ?? "http://localhost:8893";
const output = process.argv[3] ?? "/tmp/fuse-birds-phones";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors: string[] = [];
const pages: Page[] = [];
async function openDevices() {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 430, height: 932 },
    { width: 1440, height: 900 },
  ]) {
    const context = await browser.newContext({
      viewport,
      isMobile: viewport.width < 500,
      hasTouch: viewport.width < 500,
      deviceScaleFactor: viewport.width < 500 ? 2 : 1,
    });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    pages.push(page);
  }
}

async function aimPoint(first: Page) {
  const canvas = first.locator("canvas[data-ready]");
  const box = await canvas.boundingBox();
  assert.ok(box);
  const turned = await canvas.evaluate(
    (element) =>
      element.ownerDocument.documentElement.dataset.fuiPlay === "turned" &&
      !!element.closest(".fui-play-stage"),
  );
  // Invert the play screen's pointInBox on upright phones, where the stage
  // rotates clockwise. Full Map still fits the same world into its local axes.
  const width = turned ? box.height : box.width;
  const height = turned ? box.width : box.height;
  const scale = Math.min(width / 1536, height / 768);
  // Spawn pad height is 350–409, within the 48 CSS-pixel aim target.
  const dx = (70 - 768) * scale;
  const dy = (380 - 384) * scale;
  const point = {
    id: 1,
    x: box.x + box.width / 2 + (turned ? -dy : dx),
    y: box.y + box.height / 2 + (turned ? dx : dy),
  };
  return point;
}

async function exercisePhones() {
  await openDevices();
  const [first, second, tv] = pages as [Page, Page, Page];
  await first.goto(`${base}/fuse-birds/?mute`);
  await openPlayOptions(first);
  await first.getByRole("button", { name: "Host room" }).click();
  await takeHostSeat(first, "SKYE");
  // The room's code is on its invitation and in the address; Shared TV is the host's choice in the room.
  const code = new URL(first.url()).searchParams.get("room")!;
  await first.getByRole("checkbox", { name: /^Shared TV/ }).check();
  await first
    .getByRole("button", { name: "OPEN TV SCREEN", exact: true })
    .waitFor();
  await second.goto(`${base}/fuse-birds/?room=${code}&mute`);
  await takeHostSeat(second, "EMBER");
  await first.locator(".fui-room-players").getByText("EMBER").waitFor();
  await tv.goto(`${base}/fuse-birds/?room=${code}&display=1&mute`);
  await first.getByRole("button", { name: "START BATTLE" }).click();
  for (const page of pages)
    await page
      .locator('canvas[data-ready="true"]')
      .waitFor({ timeout: 60_000 });
  await first
    .getByRole("button", { name: "Scatter Bomb, 3 shots remaining" })
    .click();
  await first.getByRole("button", { name: "FULL MAP", exact: true }).click();
  const peerZoom = await second
    .getByLabel("Map zoom", { exact: true })
    .innerText();
  const turn = await first.locator(".birds-room").getAttribute("data-turn");
  await first.bringToFront();
  const cdp = await first.context().newCDPSession(first);
  async function startAim() {
    const point = await aimPoint(first);
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ ...point, x: point.x + 20, y: point.y + 20 }],
    });
    await first.locator('canvas[data-gesture="aim"]').waitFor();
    return { ...point, x: point.x + 20, y: point.y + 20 };
  }
  async function checkPinch() {
    const point = await startAim();
    const other = { id: 2, x: point.x + 100, y: point.y };
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point, other],
    });
    await first.locator('canvas[data-gesture="pinch"]').waitFor();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [point, { ...other, x: other.x + 90 }],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await first.locator('canvas[data-gesture="idle"]').waitFor();
    assert.notEqual(
      await first.getByLabel("Map zoom", { exact: true }).innerText(),
      "100%",
    );
    assert.equal(
      await second.getByLabel("Map zoom", { exact: true }).innerText(),
      peerZoom,
    );
    assert.equal(await tv.locator(".birds-camera").isHidden(), true);
    for (const [index, page] of pages.entries())
      await page.screenshot({ path: `${output}/different-views-${index}.png` });
  }
  await checkPinch();

  async function cancelOnResize() {
    // Chromium refuses a window resize in native fullscreen. Leave it before
    // aiming so only the resize can cancel the new gesture.
    await first.evaluate(async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
    });
    await first.getByRole("button", { name: "FULL MAP", exact: true }).click();
    await startAim();
    await first.setViewportSize({ width: 844, height: 390 });
    await first.locator('canvas[data-gesture="idle"]').waitFor();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }
  await cancelOnResize();

  async function cancelOnBlur() {
    await first.getByRole("button", { name: "FULL MAP", exact: true }).click();
    await startAim();
    // Browser event dispatch exercises the app's blur listener; it is not physical OS focus evidence.
    await first.evaluate(() => window.dispatchEvent(new Event("blur")));
    await first.locator('canvas[data-gesture="idle"]').waitFor();
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    assert.equal(
      await first.locator(".birds-room").getAttribute("data-turn"),
      turn,
    );
    for (const page of pages)
      await page
        .getByRole("button", { name: "Scatter Bomb, 3 shots remaining" })
        .waitFor();
    await first.screenshot({ path: `${output}/landscape-cancelled.png` });
  }
  await cancelOnBlur();

  async function checkNewGesture() {
    // A new gesture must remain usable after external cancellation.
    await first.bringToFront();
    await startAim();
    await first.keyboard.press("Escape");
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
  }
  await checkNewGesture();

  assert.deepEqual(errors, []);
  console.log(
    `Room ${code}: two independent emulated phone views and full-map TV; pinch, viewport resize and dispatched blur cancel an active aim without spending ammo. ${output}`,
  );
}

try {
  await exercisePhones();
} catch (error) {
  for (const [index, page] of pages.entries()) {
    console.error(await page.locator("body").innerText());
    await page.screenshot({ path: `${output}/failure-${index}.png` });
  }
  throw error;
} finally {
  await browser.close();
}
