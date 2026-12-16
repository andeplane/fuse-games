import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import type { Page } from "playwright";
import { openCraftSetup } from "./fuse-craft-launch.js";

// Real menu -> sandbox flow; Chromium CDP supplies trusted multi-touch input.
// Phone emulation is not a physical-device or real-network qualification.
const url =
  process.argv[2] ??
  process.env.FUSE_CRAFT_URL ??
  "http://127.0.0.1:5174/games/fuse-craft/?mute";
export const output = process.argv[3] ?? "/tmp/neural-rts-smoke";
await mkdir(output, { recursive: true });

export async function start(
  page: Page,
  mode: "sandbox" | "skirmish" = "sandbox",
) {
  await openCraftSetup(page, url);
  if (mode === "skirmish")
    await page.locator('[data-action="mode-skirmish"]').click();
  else await page.locator('[data-action="mode-sandbox"]').click();
  await page.locator('[data-action="start"]').click();
  await page.locator(".command-dock").waitFor();
}

export async function view(page: Page) {
  return (await page.locator("#nd-board").getAttribute("viewBox"))!
    .split(" ")
    .map(Number);
}

export async function settled(page: Page) {
  await page.waitForFunction(
    () =>
      // No named inner functions: tsx would inject an undefined __name helper.
      new Promise<boolean>((resolve) => {
        const board = document.querySelector("#nd-board")!;
        const before = board.getAttribute("viewBox");
        requestAnimationFrame(() =>
          requestAnimationFrame(() =>
            resolve(board.getAttribute("viewBox") === before),
          ),
        );
      }),
  );
}

export async function zoomOut(page: Page) {
  for (let i = 0; i < 8; i++)
    await page.locator("#nd-viewport").dispatchEvent("wheel", {
      deltaY: 3000,
      clientX: 150,
      clientY: 150,
    });
}

export async function cancelled(page: Page, value: boolean) {
  await page.waitForFunction(
    (disabled) =>
      document
        .querySelector('[data-action="cancel-build"]')
        ?.getAttribute("aria-disabled") === String(disabled),
    value,
  );
}

export async function geometry(page: Page) {
  const size = page.viewportSize()!;
  const board = (await page.locator("#nd-viewport").boundingBox())!;
  const dock = (await page.locator(".command-dock").boundingBox())!;
  assert.equal(
    board.width,
    size.width,
    "battlefield must use full screen width",
  );
  assert.ok(
    board.height > size.height / 2,
    "battlefield retains most of the screen",
  );
  if (await page.locator("html[data-fui-play]").count()) {
    // In full-screen play the camera reaches every edge behind floating controls.
    const bar = (await page.locator(".battle-topbar").boundingBox())!;
    assert.ok(
      Math.abs(board.y) < 1 && Math.abs(board.height - size.height) < 1,
      "play camera fills the viewport",
    );
    assert.ok(
      Math.abs(dock.y + dock.height - size.height) < 1,
      "floating dock is pinned to the bottom",
    );
    assert.ok(
      dock.y > bar.y + bar.height,
      "play area remains accessible between controls",
    );
  } else
    assert.ok(
      dock.y >= board.y + board.height - 1,
      "dock sits below the battlefield",
    );
  assert.ok(dock.y + dock.height <= size.height + 1, "dock fits on screen");
  assert.equal(
    await page
      .locator(
        '[data-action="zoom-in"], [data-action="zoom-out"], [data-action="zoom-fit"]',
      )
      .count(),
    0,
    "no on-screen zoom buttons",
  );
  assert.equal(await page.locator(".hud-popover").count(), 0, "no HUD popover");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
    "no horizontal page scroll",
  );
  // Measure every control in one pass: the dock re-renders while the match
  // runs, so per-element locators can go stale between listing and measuring.
  const offscreen = await page.evaluate(
    ({ width, height }) =>
      [
        ...document.querySelectorAll(
          ".command-dock button, .command-dock input, .battle-topbar button",
        ),
      ]
        .filter((control) => {
          const box = control.getBoundingClientRect();
          return !(
            box.x >= 0 &&
            box.y >= 0 &&
            box.right <= width + 1 &&
            box.bottom <= height + 1
          );
        })
        .map(
          (control) =>
            control.getAttribute("data-action") ??
            control.textContent?.trim() ??
            control.tagName,
        ),
    size,
  );
  assert.deepEqual(offscreen, [], "every HUD control stays on screen");
}

// Chromium rejects viewport changes while the host window is in native fullscreen.
export async function resizePhone(
  page: Page,
  size: { width: number; height: number },
) {
  await page.evaluate(async () => {
    if (document.fullscreenElement) await document.exitFullscreen();
  });
  await page.setViewportSize(size);
}
