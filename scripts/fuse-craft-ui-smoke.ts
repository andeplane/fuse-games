import assert from "node:assert/strict";
import { chromium, webkit, type Page } from "playwright";
import { checkDesktop } from "./fuse-craft-ui-desktop.js";
import { checkPhone } from "./fuse-craft-ui-phone.js";
import {
  resizePhone,
  output,
  start,
  geometry,
} from "./fuse-craft-ui-driver.js";
async function checkSkirmish(page: Page, device: string, name: string) {
  if (device === "phone") await resizePhone(page, { width: 390, height: 844 });
  await start(page, "skirmish");
  await geometry(page);
  // Skirmish starts on the default map, Cortex Crossing (29 x 23 hexes).
  assert.equal(
    await page.locator(".terrain-layer .hex").count(),
    667,
    "skirmish renders every Cortex Crossing hex",
  );
  assert.equal(
    await page.locator(".structure-brain").count(),
    2,
    "skirmish shows both brains",
  );
  assert.deepEqual(
    await page
      .locator(".command-card .command-button")
      .evaluateAll((buttons) =>
        buttons
          .slice(0, 3)
          .map((b) => [
            b.getAttribute("data-action"),
            b.getAttribute("aria-keyshortcuts"),
          ]),
      ),
    [
      ["panel-particles", "Q"],
      ["panel-build", "W"],
      ["panel-research", "E"],
    ],
  );
  await page.locator('[data-action="panel-particles"]').click();
  await page.locator('[data-action="particle-heavy"]').focus();
  assert.match(
    await page.locator("#help-particle-heavy").innerText(),
    /Ballistics/,
  );
  assert.equal(
    await page
      .locator('[data-action="particle-heavy"]')
      .getAttribute("aria-disabled"),
    "true",
  );
  await page.locator('[data-action="close-panel"]').click();

  await checkSkirmishMotion(page);
  await page.screenshot({
    path: `${output}/${name}-skirmish-${device}.png`,
  });
}
async function checkSkirmishMotion(page: Page) {
  await page.waitForFunction(
    () => document.querySelectorAll(".structure-layer .structure").length > 2,
  );
  assert.ok((await page.locator(".supply-orbit").count()) >= 2);
  assert.ok(
    (await page.locator(".network-link:not(.disconnected-link)").count()) > 0,
  );
  const sway = ".structure-neuron:not(.disconnected) .dendrite-side";
  const breath = await page.locator(sway).first().getAttribute("transform");
  await page.waitForFunction(
    ([selector, before]) =>
      document.querySelector(selector!)?.getAttribute("transform") !== before,
    [sway, breath],
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction((selector) => {
    const current = document.querySelector(selector);
    return (
      current?.isConnected && getComputedStyle(current).transform === "none"
    );
  }, sway);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const rotation = await page
    .locator(".supply-orbit")
    .first()
    .evaluate((el) => getComputedStyle(el).transform);
  await page.waitForFunction(
    (before) =>
      getComputedStyle(document.querySelector(".supply-orbit")!).transform !==
      before,
    rotation,
  );
}
for (const [name, engine] of [
  ["chromium", chromium],
  ["webkit", webkit],
] as const) {
  const browser = await engine.launch();
  const errors: string[] = [];
  try {
    const desktop = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    desktop.on("pageerror", (error) => errors.push(error.message));

    await checkDesktop(desktop, name);
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    const phone = await context.newPage();
    phone.on("pageerror", (error) => errors.push(error.message));

    await checkPhone(phone, name);
    // Actual menu-to-skirmish flow on both desktop and phone; no staged world.
    for (const [device, page] of [
      ["desktop", desktop],
      ["phone", phone],
    ] as const) {
      await checkSkirmish(page, device, name);
    }
    assert.deepEqual(errors, []);
    console.log(
      `${name}: full-width HUD, wheel zoom, drag, modal, panels, phone layout and landscape passed${name === "chromium" ? "; trusted pinch/pan passed" : ""}`,
    );
  } finally {
    await browser.close();
  }
}
