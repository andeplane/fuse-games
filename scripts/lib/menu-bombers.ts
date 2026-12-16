import assert from "node:assert/strict";
import { openPlayOptions, takeHostSeat } from "./main-menu.js";

import type { Browser, Page } from "playwright";

import type { BombersRuntime } from "../../games/fuse-bombers/src/online/runtime.js";
import type { Flow } from "../../games/fuse-bombers/src/app/flow.js";

import { newSmokePage } from "./browser.js";

import { smokeTimeout } from "../smoke-timeout.js";

import { collapsed, openGameMenu } from "./menu-keyboard.js";

interface Run {
  browser: Browser;
  base: string;
  shots: string;
  results: object[];
}

export async function checkBombersLocalResume({
  browser,
  base,
  results,
}: Run): Promise<void> {
  await using page = await newSmokePage(
    browser,
    {
      viewport: { width: 1440, height: 900 },
    },
    20_000,
  );
  await page.goto(new URL("fuse-bombers/?local&mute&debug&seed=42", base).href);
  await page.locator("#screen[data-screen='lobby']").waitFor();
  for (const close of ["resume", "escape"] as const) {
    await openGameMenu(page);
    if (close === "escape") await page.keyboard.press("Escape");
    else
      await page
        .getByRole("button", { name: "BACK TO GAME", exact: true })
        .click();
    // The menu is the bar's dialog: play resumes, at the arena, once the dialog has closed.
    await page.waitForFunction(
      () => document.activeElement?.tagName === "CANVAS",
    );
    await page.keyboard.press("Space");
    await page.waitForFunction((joined) => {
      const flow = (window as Window & { fuseBombers?: { flow: Flow } })
        .fuseBombers!.flow;
      return flow.lobby.devices.includes("key:WASD") === joined;
    }, close === "resume");
    await collapsed(page);
  }
  await page.keyboard.press("Space");
  await page.keyboard.press("Enter");
  await page.locator("#screen[data-screen='playing']").waitFor();
  for (const close of ["resume", "escape"] as const) {
    await page.waitForFunction(() => {
      const flow = (window as Window & { fuseBombers?: { flow: Flow } })
        .fuseBombers!.flow;
      return (
        flow.view.castles[0]?.alive && flow.view.castles[0].reloadTicks === 0
      );
    });
    const before = await page.evaluate(
      () =>
        (window as Window & { fuseBombers?: { flow: Flow } }).fuseBombers!.flow
          .view.castles[0]!.stats.rocketsFired,
    );
    await openGameMenu(page);
    if (close === "escape") await page.keyboard.press("Escape");
    else
      await page
        .getByRole("button", { name: "BACK TO GAME", exact: true })
        .click();
    // The menu is the bar's dialog: play resumes, at the arena, once the dialog has closed.
    await page.waitForFunction(
      () => document.activeElement?.tagName === "CANVAS",
    );
    await page.keyboard.press("Space");
    await page.waitForFunction(
      (shots) =>
        (window as Window & { fuseBombers?: { flow: Flow } }).fuseBombers!.flow
          .view.castles[0]!.stats.rocketsFired > shots,
      before,
    );
    await collapsed(page);
  }
  results.push({
    game: "fuse-bombers",
    localKeyboardAfterResumeAndEscape: true,
  });
}

export async function checkBombersArrows(
  page: Page,
  results: object[],
): Promise<void> {
  // Existing read-only ?debug surface: observe ordinary authoritative inputs and motion,
  // without injecting controls, mutating state or treating a queued send as applied input.
  await page.waitForFunction(() => {
    const runtime = (
      window as Window & { fuseBombers?: { runtime: BombersRuntime } }
    ).fuseBombers?.runtime;
    const room = runtime?.roomState();
    return room?.stage === "running" && room.tick >= room.startAt;
  });
  const before = await page.evaluate(() => {
    const runtime = (
      window as Window & { fuseBombers?: { runtime: BombersRuntime } }
    ).fuseBombers!.runtime;
    const room = runtime.roomState()!;
    return room.world!.castles[room.ships.indexOf(runtime.self)]!.x;
  });
  await page.locator("canvas").click();
  await page.keyboard.down("ArrowRight");
  await page.waitForFunction((x) => {
    const runtime = (
      window as Window & { fuseBombers?: { runtime: BombersRuntime } }
    ).fuseBombers!.runtime;
    const room = runtime.roomState()!;
    return room.world!.castles[room.ships.indexOf(runtime.self)]!.x > x + 10;
  }, before);
  await page.keyboard.up("ArrowRight");
  for (const [key, bit] of [
    ["ArrowUp", 1],
    ["ArrowDown", 2],
    ["ArrowLeft", 4],
    ["ArrowRight", 8],
  ] as const) {
    await page.keyboard.down(key);
    await page.waitForFunction((held) => {
      const runtime = (
        window as Window & { fuseBombers?: { runtime: BombersRuntime } }
      ).fuseBombers!.runtime;
      return runtime.roomState()?.held[runtime.self] === held;
    }, bit);
    await page.keyboard.up(key);
    await page.waitForFunction(() => {
      const runtime = (
        window as Window & { fuseBombers?: { runtime: BombersRuntime } }
      ).fuseBombers!.runtime;
      return !runtime.roomState()?.held[runtime.self];
    });
  }
  const after = await page.evaluate(() => {
    const runtime = (
      window as Window & { fuseBombers?: { runtime: BombersRuntime } }
    ).fuseBombers!.runtime;
    const room = runtime.roomState()!;
    return room.world!.castles[room.ships.indexOf(runtime.self)]!.x;
  });
  results.push({ game: "fuse-bombers", arrowRight: { before, after } });
}

export async function checkBombersDisplay({
  browser,
  base,
  shots,
  results,
}: Run): Promise<void> {
  await using context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  context.setDefaultTimeout(smokeTimeout(20_000));
  const host = await context.newPage();
  await host.goto(new URL("fuse-bombers/?mute", base).href);
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await takeHostSeat(host, "Menu smoke");
  // Shared TV is the host's choice in the room.
  await host.getByRole("checkbox", { name: /^Shared TV/ }).check();
  await host
    .getByRole("button", { name: "OPEN TV SCREEN", exact: true })
    .waitFor();
  await host
    .getByRole("button", { name: /^Add AI$/i, exact: true })
    .first()
    .click();
  const display = await context.newPage();
  const url = new URL(host.url());
  url.searchParams.set("display", "1");
  url.searchParams.set("mute", "");
  await display.goto(url.href);
  await display.locator(".fb-online[data-screen='lobby']").waitFor();
  await host.getByRole("button", { name: "START", exact: true }).click();
  const guide = display.locator(".fui-round-controls:visible");
  await guide.waitFor();
  assert.match(await guide.innerText(), /PHONE CONTROLS/);
  assert.match(await guide.innerText(), /FIRE/);
  assert.doesNotMatch(await guide.innerText(), /Join a seat|Space|WASD/);
  await display.screenshot({ path: `${shots}/bombers-tv-startup.png` });
  results.push({ game: "fuse-bombers", sharedTvPhoneInstructions: true });
}
