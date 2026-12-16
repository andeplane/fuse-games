import assert from "node:assert/strict";
import type { Page } from "playwright";
import {
  output,
  view,
  zoomOut,
  start,
  cancelled,
  settled,
  geometry,
} from "./fuse-craft-ui-driver.js";
async function checkPlacement(desktop: Page, name: string) {
  await start(desktop);
  await geometry(desktop);
  await desktop.locator('.terrain-layer [data-cell="14"]').hover();
  assert.equal(
    await desktop
      .locator('.terrain-layer [data-cell="14"]')
      .evaluate((tile) =>
        tile.lastElementChild?.classList.contains("hex-hover-outline"),
      ),
    true,
    "hover outline paints above its texture",
  );
  await desktop
    .locator('.terrain-layer [data-cell="14"]')
    .screenshot({ path: `${output}/${name}-hover-hex.png` });
  assert.deepEqual(
    await desktop.locator(".command-card kbd").allTextContents(),
    ["Q", "W", "E", "A", "S", "D"],
  );
  await desktop.screenshot({ path: `${output}/${name}-desktop.png` });
  assert.ok(await desktop.locator(".firing-range-cell").count());
  assert.equal(
    await desktop.locator(".firing-range-layer").getAttribute("pointer-events"),
    "none",
  );
  await desktop.locator('[data-action="panel-build"]').click();
  await desktop.locator('[data-action="build-siege"]').focus();
  await desktop.locator('[data-action="build-siege"]').hover();
  await desktop.locator("#help-build-siege").waitFor({ state: "visible" });
  assert.match(
    await desktop.locator("#help-build-siege").innerText(),
    /Fires exactly 3 traversable hex steps away; cannot hit within 2 steps/,
  );
  await desktop.screenshot({ path: `${output}/${name}-siege-range.png` });
  await desktop.locator('[data-action="build-neuron"]').click();
  await desktop.locator('.terrain-layer [data-cell="13"]').hover();
  assert.equal(
    await desktop.locator(".placement-preview").getAttribute("data-valid"),
    "false",
  );
  await desktop.locator('.terrain-layer [data-cell="13"]').click();
  assert.equal(
    await desktop.locator(".placement-instructions").count(),
    1,
    "invalid click stays in placement",
  );
  await desktop.locator('.terrain-layer [data-cell="14"]').hover();
  assert.equal(
    await desktop.locator(".placement-preview").getAttribute("data-valid"),
    "true",
  );
  assert.equal(
    await desktop.locator(".placement-preview .neuron-body").count(),
    1,
  );
  await desktop.screenshot({ path: `${output}/${name}-placement.png` });
  await desktop.locator('[data-action="cancel-placement"]').click();
  await desktop.keyboard.press("q");
  assert.equal(
    await desktop.locator(".placement-instructions").count(),
    1,
    "Cancel returns keyboard focus to game",
  );
  await desktop.keyboard.press("Escape");
  assert.equal(await desktop.locator(".placement-preview image").count(), 0);
  await desktop.keyboard.press("a");
}
async function checkCamera(desktop: Page) {
  const initial = await view(desktop);
  await desktop.mouse.move(720, 360);
  await desktop.mouse.wheel(0, -300);
  await desktop.waitForFunction(
    (width) =>
      Number(
        document
          .querySelector("#nd-board")!
          .getAttribute("viewBox")!
          .split(" ")[2],
      ) < width,
    initial[2]!,
  );
  const zoomed = await view(desktop);
  const selection = await desktop.locator(".tile-heading").innerText();
  await desktop.mouse.down();
  await desktop.mouse.move(570, 300, { steps: 8 });
  await desktop.mouse.up();
  assert.notDeepEqual(await view(desktop), zoomed, "drag must pan");
  assert.equal(
    await desktop.locator(".tile-heading").innerText(),
    selection,
    "drag must not select",
  );

  return zoomed[2]!;
}
async function checkMenus(desktop: Page, name: string) {
  const panned = await view(desktop);
  await desktop.getByRole("button", { name: "Reset", exact: true }).click();
  const confirmation = desktop.getByRole("alertdialog");
  await confirmation.waitFor();
  await confirmation.getByRole("button", { name: "Keep playing" }).focus();
  await desktop.keyboard.press("Shift+Tab");
  assert.equal(
    await desktop.locator(":focus").getAttribute("data-action"),
    "confirm-reset",
    "Confirmation wraps keyboard focus",
  );
  await desktop.keyboard.press("Escape");
  await confirmation.waitFor({ state: "hidden" });
  assert.deepEqual(
    await view(desktop),
    panned,
    "canceling reset must preserve camera",
  );
  await desktop.locator("#nd-board").focus();
  await desktop.keyboard.press("e");
  await desktop.locator('.command-card[data-panel="research"]').waitFor();
  assert.deepEqual(
    await desktop.locator(".command-card kbd").allTextContents(),
    ["Q", "W", "E", "A", "S", "D"],
  );
  await desktop.locator('[data-action="research-growth"]').hover();
  await desktop.locator("#help-research-growth").waitFor({ state: "visible" });
  assert.match(
    await desktop.locator("#help-research-growth").innerText(),
    /Faster neuron construction/,
    "Growth help describes faster neuron construction",
  );
  await desktop.screenshot({ path: `${output}/${name}-research.png` });
  await desktop.keyboard.press("Escape");
  await desktop.locator('.command-card[data-panel="inspect"]').waitFor();
}
async function checkMouseRelease(desktop: Page, name: string, width: number) {
  await zoomOut(desktop);
  await desktop.waitForFunction(
    (width) =>
      Number(
        document
          .querySelector("#nd-board")!
          .getAttribute("viewBox")!
          .split(" ")[2],
      ) > width,
    width,
  );
  // Release outside the viewport before mouse capture: later hover must not pan.
  const fitted = await view(desktop);
  await desktop.mouse.move(300, 45);
  await desktop.mouse.down();
  await desktop.mouse.move(300, 42);
  await desktop.mouse.up();
  await desktop.mouse.move(350, 150);
  // Edge scrolling (on by default) legitimately pans while the mouse rests in
  // the top edge zone; let it settle before checking that hover cannot pan.
  await settled(desktop);
  const released = await view(desktop);
  await desktop.mouse.move(450, 250, { steps: 4 });
  assert.deepEqual(
    await view(desktop),
    released,
    "released mouse must not continue panning",
  );
  assert.equal(
    await desktop.evaluate(() => getSelection()?.toString()),
    "",
    "panning must not select page text",
  );
  // WheelEvent deltaMode 1 is measured in lines, not pixels.
  await desktop.locator("#nd-viewport").dispatchEvent("wheel", {
    deltaY: -3,
    deltaMode: 1,
    clientX: 720,
    clientY: 350,
  });
  assert.ok(
    (await view(desktop))[2]! < fitted[2]! * 0.95,
    "line-mode wheel must zoom meaningfully",
  );
  await zoomOut(desktop);
  await desktop.screenshot({ path: `${output}/${name}-fit.png` });
}
// On a fitted map the resource bar can cover the centre of the top brain.
// Click the exposed part of its ellipse with Playwright's normal hit checks.
async function selectBrain(page: Page) {
  const hit = page.locator('.structure[data-cell="13"] .structure-hit');
  const position = await hit.evaluate((node) => {
    const box = node.getBoundingClientRect();
    const x = box.width / 2;
    for (const part of [0.5, 0.7, 0.85, 0.95]) {
      const y = part * box.height;
      if (document.elementFromPoint(box.left + x, box.top + y) === node)
        return { x, y };
    }
    throw new Error("Brain has no exposed hit target");
  });
  await hit.click({ position });
}

async function checkConstruction(desktop: Page, name: string) {
  await desktop.locator('.terrain-layer [data-cell="14"]').click();
  await desktop.keyboard.press("w");
  await desktop.keyboard.press("q");
  await desktop.locator('.terrain-layer [data-cell="14"]').click();
  await cancelled(desktop, false);
  await desktop.waitForFunction(
    () =>
      Number(
        document
          .querySelector('[data-action="build-neuron"] [role="progressbar"]')
          ?.getAttribute("aria-valuenow"),
      ) > 0,
  );
  await desktop.keyboard.press("s");
  await cancelled(desktop, true);
  await desktop.keyboard.press("w");
  await desktop.locator('.terrain-layer [data-cell="14"]').click();
  await cancelled(desktop, false);
  await desktop.locator('.construction-body[data-cell="14"]').waitFor();
  await desktop.screenshot({ path: `${output}/${name}-construction.png` });
  await desktop.keyboard.press("s");
  await cancelled(desktop, true);
  assert.equal(
    await desktop.locator('.construction-body[data-cell="14"]').count(),
    0,
  );
  await desktop.keyboard.press("a");
  await desktop.keyboard.press("d");
  await desktop.locator('.command-card[data-panel="activity"]').waitFor();
  await desktop.keyboard.press("a");
  await selectBrain(desktop);
  await desktop.keyboard.press("s");
  await desktop.waitForFunction(
    () =>
      document
        .querySelector('[data-action="auto-expand"]')
        ?.getAttribute("aria-pressed") === "true",
  );
  await desktop.waitForFunction(
    () => document.querySelectorAll(".queue-mark").length > 0,
  );
  await desktop.screenshot({ path: `${output}/${name}-auto-expand.png` });
  await desktop.keyboard.press("s");
  await desktop.waitForFunction(
    () =>
      document
        .querySelector('[data-action="auto-expand"]')
        ?.getAttribute("aria-pressed") === "false",
  );
}
export async function checkDesktop(desktop: Page, name: string) {
  await checkPlacement(desktop, name);
  const zoomWidth = await checkCamera(desktop);
  await checkMenus(desktop, name);
  await checkMouseRelease(desktop, name, zoomWidth);
  await checkConstruction(desktop, name);
}
