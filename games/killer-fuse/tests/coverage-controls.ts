import assert from "node:assert/strict";
import type { Page } from "playwright";
import { openTopMenu } from "../../../scripts/lib/top-menu.js";

export async function adjustPreferences(page: Page, enabled: boolean) {
  await openTopMenu(page);
  await page
    .getByRole("button", { name: "Player options", exact: true })
    .click();
  const menu = page.locator(".fui-top-bar-menu[open]");
  const sound = menu.locator(".fui-player-sound");
  const effects = menu.getByRole("checkbox", {
    name: "Sound effects",
    exact: true,
  });
  const hold = menu.locator(".kf-hold input");
  // Landing choices should seed the in-room controls, where the user can change them again.
  assert.equal(await sound.textContent(), enabled ? "Sound off" : "Sound on");
  assert.equal(await effects.isChecked(), !enabled);
  assert.equal(await hold.isChecked(), enabled);
  await sound.click();
  await effects.setChecked(enabled);
  await hold.setChecked(!enabled);
  assert.equal(await sound.textContent(), enabled ? "Sound on" : "Sound off");
  assert.deepEqual(
    await page.evaluate(() => [
      localStorage.getItem("killer-fuse-muted"),
      localStorage.getItem("killer-fuse-effects"),
      localStorage.getItem("killer-fuse-hold-to-flap"),
    ]),
    enabled ? ["0", "1", "0"] : ["1", "0", "1"],
  );
  await page.keyboard.press("Escape");
  await menu
    .getByRole("button", { name: "Player options", exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
}

export async function useStick(page: Page) {
  const stick = page.locator(".kf-stick");
  await stick.waitFor();
  const box = await stick.boundingBox();
  assert.ok(box);
  const start = { id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [start],
    });
    const moved = { ...start, x: start.x + box.width / 3 };
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [moved],
    });
    await page.waitForFunction(() => {
      const knob = document.querySelector<HTMLElement>(".kf-knob");
      return (
        knob &&
        knob.style.transform !== "" &&
        knob.style.transform !== "translate(0px, 0px)"
      );
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLElement>(".kf-knob")?.style.transform === "",
    );
  } finally {
    await cdp.detach();
  }
}

export async function verifyTelemetry(page: Page) {
  await page.waitForFunction(() => {
    const position = window.__killerFuseProbe;
    return (
      (window.__killerFuse?.confirmedTick() ?? -1) >= 0 &&
      position &&
      position.step > 0 &&
      Number.isFinite(position.x) &&
      Number.isFinite(position.y)
    );
  });
  const progress = await page.evaluate(() => {
    const api = window.__killerFuse!;
    return {
      confirmed: api.confirmedTick(),
      tick: api.frame()!.tick,
      metrics: api.metrics(),
    };
  });
  assert.ok(progress.confirmed >= 0 && progress.confirmed <= progress.tick);
  assert.equal(progress.metrics.mismatches, 0);
  assert.deepEqual(progress.metrics.refused, []);
  assert.ok(progress.metrics.steps > 0);
}
