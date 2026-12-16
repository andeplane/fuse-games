import assert from "node:assert/strict";
import test from "node:test";
import { Window as BrowserWindow } from "happy-dom";
import { createPlayScreen, localPoint, stageBox } from "fuse-ui";
import { browserPlayDevice } from "../src/play-screen.js";
import { browserTouchDevice } from "../src/touch-guard.js";

test("a refused orientation lock still maps playfield input and leaves page controls upright", (t) => {
  const browser = new BrowserWindow({ width: 390, height: 844 });
  t.after(() => browser.happyDOM.close());
  const win = browser as unknown as Window;
  const document = win.document;
  const requests: string[] = [];
  Object.defineProperty(win, "screen", {
    value: {
      orientation: {
        async lock(to: string) {
          requests.push(to);
          throw new Error("unsupported");
        },
        unlock() {
          requests.push("unlock");
        },
      },
    },
  });
  const device = browserPlayDevice(win);
  const stage = document.createElement("section");
  const pad = document.createElement("button");
  const menu = document.createElement("button");
  stage.append(pad);
  document.body.append(stage, menu);
  for (const el of [pad, menu])
    el.getBoundingClientRect = () => new browser.DOMRect(30, 50, 70, 120);
  const screen = createPlayScreen({
    stage,
    device: { ...device, touch: () => true },
    wide: true,
  });
  screen.update(true);
  assert.equal(screen.mode(), "turned");
  assert.deepEqual(stageBox(pad), {
    left: 50,
    top: 290,
    right: 170,
    bottom: 360,
  });
  assert.deepEqual(localPoint(pad, 45, 80), {
    x: 30,
    y: 55,
    width: 120,
    height: 70,
  });
  assert.deepEqual(localPoint(menu, 45, 80), {
    x: 15,
    y: 30,
    width: 70,
    height: 120,
  });
  screen.destroy();
  assert.deepEqual(requests, ["landscape", "unlock"]);
  assert.deepEqual(stageBox(pad), {
    left: 30,
    top: 50,
    right: 100,
    bottom: 170,
  });
});

test("the touch fullscreen request prefers the standard API and falls back on older phones", async (t) => {
  const browser = new BrowserWindow({ width: 390, height: 844 });
  t.after(() => browser.happyDOM.close());
  const win = browser as unknown as Window;
  const root = win.document.documentElement;
  const requests: string[] = [];
  Object.defineProperty(root, "webkitRequestFullscreen", {
    value: () => requests.push("webkit"),
  });
  Object.defineProperty(root, "requestFullscreen", {
    configurable: true,
    value: async (opts: FullscreenOptions) =>
      requests.push(opts.navigationUI ?? "auto"),
  });
  const device = browserTouchDevice(win);
  await device.enterFullscreen();
  assert.deepEqual(requests, ["hide"]);
  Object.defineProperty(root, "requestFullscreen", { value: undefined });
  await device.enterFullscreen();
  assert.deepEqual(requests, ["hide", "webkit"]);
});
