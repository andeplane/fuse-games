import type { Page } from "playwright";
import { openTopMenu } from "./lib/top-menu.js";
import { openPlayOptions } from "./lib/main-menu.js";
/** Browser Gamepad API harness, not physical-controller evidence. Only navigator.getGamepads is substituted;
 * the real landing, setup, input loop, runtime, simulation, dialogs and renderer run unchanged. */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { launchSelected } from "./lib/browser.js";
import type { PadSnapshot } from "../games/fuse-riders/src/client/controller-gamepad.js";

interface Sample {
  phase: string;
  players: { id: string; angle: number; bombChargeStartedTick?: number }[];
}
declare global {
  interface Window {
    testPads: (PadSnapshot | null)[];
    padFrame?: Sample;
    releaseFrames?: Sample[];
  }
}
const DESKTOP_VIEWPORT = { width: 1440, height: 1000 };
const INPUT_TIMEOUT_MS = 15000;
const STANDARD_BUTTONS = 17;
const LOCAL_RIDERS = 6;
const KEYBOARD_PLAYERS = 3;
const base = `${(process.env.BASE_URL ?? "http://localhost:4887").replace(/\/$/, "")}/fuse-riders`;
const pad = (index: number, buttons: number[] = [], axis = 0): PadSnapshot => ({
  index,
  id: "Simulated standard controller",
  mapping: "standard",
  connected: true,
  axes: [axis, 0],
  buttons: Array.from({ length: STANDARD_BUTTONS }, (_, i) => ({
    pressed: buttons.includes(i),
    value: Number(buttons.includes(i)),
  })),
});

async function installPads(page: Page) {
  await page.addInitScript(`(() => {
    window.testPads = [];
    Object.defineProperty(navigator, "getGamepads", { value: () => window.testPads });
    window.addEventListener("fuse-benchmark", (event) => {
      const sample = event.detail;
      if(sample.kind!=="snapshot")return;
      window.padFrame=sample;
      window.releaseFrames?.push(sample);
    });
  })()`);
}

async function checkEmptyLobby(page: Page) {
  await page.goto(`${base}/?mute`);
  console.log("Controller smoke: landing loaded");
  await openPlayOptions(page);
  await page.getByRole("link", { name: "PLAY LOCAL GAME CONTROLLERS" }).click();
  await page
    .getByText("No controllers detected yet.", { exact: false })
    .waitFor();
  assert.ok(
    await page.getByRole("button", { name: "START LOCAL GAME" }).isDisabled(),
  );
}

async function setPads(page: Page, pads: (PadSnapshot | null)[]) {
  await page.evaluate((values) => {
    if (!values[0]) window.releaseFrames = [];
    window.testPads = values;
  }, pads);
}

async function startLocalGame(page: Page) {
  await page.getByRole("button", { name: "START LOCAL GAME" }).click();
  await page.waitForFunction(() => window.padFrame?.phase === "playing");
  const before = await page.evaluate(() =>
    window.padFrame!.players.map((p) => p.angle),
  );

  assert.equal(before.length, LOCAL_RIDERS);
  return before;
}

async function checkControllers(page: Page) {
  // Preserve the actual local route but enable the app's existing diagnostic events for assertions.
  await page.goto(`${base}/?solo=1&local=1&mute&benchmark=1`);
  await setPads(page, [pad(0), null, pad(2)]);
  await page.getByText("2 players · 4 AI rivals").waitFor();
  await page.getByLabel("Controller 1 player name").fill("Alice");
  await page.getByLabel("Controller 3 player name").fill("Bob");
  await mkdir("artifacts", { recursive: true });
  await page.screenshot({ path: "artifacts/local-gamepads-setup.png" });
  const before = await startLocalGame(page);
  await setPads(page, [pad(0, [0], -1), null, pad(2, [0], 1)]);
  await page.waitForFunction((angles) => {
    const players = window.padFrame?.players.slice(0, 2);
    return players?.every(
      (p, i) => p.angle !== angles[i] && p.bombChargeStartedTick !== undefined,
    );
  }, before);

  await checkDisconnect(page);
}

/** A contact can end a charge before the next Playwright poll. Inspect each snapshot since the
 * disconnect or key release, with the other local players still charging on that same tick. */
async function checkRelease(page: Page, count: number) {
  await page.waitForFunction(
    (locals) =>
      window.releaseFrames?.some(
        ({ players }) =>
          players.length >= locals &&
          players[0]!.bombChargeStartedTick === undefined &&
          players
            .slice(1, locals)
            .every((p) => p.bombChargeStartedTick !== undefined),
      ),
    count,
  );
  await page.evaluate(() => {
    delete window.releaseFrames;
  });
}

async function checkDisconnect(page: Page) {
  // A missing pad cancels its charge while the other pad keeps charging.
  await setPads(page, [null, null, pad(2, [0], 1)]);
  await page.getByText("Pad 1 disconnected", { exact: false }).waitFor();
  await checkRelease(page, 2);
  await setPads(page, [pad(0, [0]), null, pad(2)]);
  await page.waitForFunction(() =>
    window.padFrame?.players
      .slice(0, 2)
      .every((p) => p.bombChargeStartedTick === undefined),
  );
  await setPads(page, [pad(0), null, pad(2)]);
  await page.screenshot({ path: "artifacts/local-gamepads-playing.png" });
}

async function checkKeyboards(page: Page) {
  // Keyboard-mode controllers are ordinary keystrokes; each configured trio owns one independent rider.
  await page.goto(`${base}/?solo=1&local=1&mute&benchmark=1`);
  await page.getByRole("button", { name: "ADD KEYBOARD PLAYER" }).click();
  await page.getByRole("button", { name: "ADD KEYBOARD PLAYER" }).click();
  await page.getByRole("button", { name: "ADD KEYBOARD PLAYER" }).click();
  await page.getByText("3 players · 3 AI rivals").waitFor();
  await page.screenshot({ path: "artifacts/local-keyboards-setup.png" });
  const keyboardBefore = await startLocalGame(page);
  for (const key of ["a", "f", "i", "Space", "m", "k"])
    await page.keyboard.down(key);
  await page.waitForFunction(
    ({ angles, count }) =>
      window.padFrame?.players
        .slice(0, count)
        .every(
          (p, i) =>
            p.angle !== angles[i] && p.bombChargeStartedTick !== undefined,
        ),
    { angles: keyboardBefore, count: KEYBOARD_PLAYERS },
  );
  await page.evaluate(() => {
    window.addEventListener(
      "keyup",
      (e) => {
        if (e.code === "Space") window.releaseFrames = [];
      },
      { capture: true, once: true },
    );
  });
  await page.keyboard.up("Space");
  await checkRelease(page, KEYBOARD_PLAYERS);
  await openTopMenu(page);
  await page
    .getByRole("button", { name: "Keyboard controls", exact: true })
    .click();
  const help = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await help.waitFor();
  await page.waitForFunction(
    (count) =>
      window.padFrame?.players
        .slice(0, count)
        .every((p) => p.bombChargeStartedTick === undefined),
    KEYBOARD_PLAYERS,
  );
  for (const key of ["a", "f", "i", "m", "k"]) await page.keyboard.up(key);
  await help.getByRole("button", { name: "Back", exact: true }).click();
}

const browser = await launchSelected("chromium", { headless: true });
console.log("Controller smoke: browser launched");
const errors: string[] = [];
try {
  const page = await browser.newPage({ viewport: DESKTOP_VIEWPORT });
  page.setDefaultTimeout(INPUT_TIMEOUT_MS);
  page.on("pageerror", (e) => errors.push(e.message));
  await installPads(page);
  await checkEmptyLobby(page);
  await checkControllers(page);
  await checkKeyboards(page);
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      browser: process.env.BROWSER ?? "chromium",
      independentSteeringAndCharges: true,
      disconnectCancellation: true,
      keyboardModeControllers: "A/D/Space, E/F/M and I/G/K",
      errors,
    }),
  );
} finally {
  await browser.close();
}
