import assert from "node:assert/strict";

import type { Page } from "playwright";

import type { BombersRuntime } from "../../games/fuse-bombers/src/online/runtime.js";

/** A game's menu is on the page or, in most games, "Game controls" in the bar's menu: open that one first. */
export async function openGameMenu(page: Page): Promise<void> {
  const trigger = page.locator(".fui-game-menu-trigger");
  if (!(await trigger.isVisible()))
    await page
      .getByRole("button", { name: "Open game menu", exact: true })
      .click();
  await trigger.click();
}

/** The menu has closed. In the bar's menu that follows the dialog's own close, a moment after the key or click. */
export async function collapsed(page: Page): Promise<void> {
  await page
    .locator('.fui-game-menu-trigger[aria-expanded="false"]')
    .waitFor({ state: "attached" });
}

type Close = "escape" | "resume";

async function waitForShots(page: Page) {
  await page.waitForFunction(() => {
    const runtime = (
      window as Window & { fuseBombers?: { runtime: BombersRuntime } }
    ).fuseBombers!.runtime;
    const room = runtime.roomState()!;
    const ship = room.ships.indexOf(runtime.self);
    const castle = room.world?.castles[ship];
    const ghost = room.world?.ghosts.find((ghost) => ghost.owner === ship);
    return castle?.alive ? castle.reloadTicks === 0 : ghost?.reloadTicks === 0;
  });
  return await page.evaluate(() => {
    const runtime = (
      window as Window & { fuseBombers?: { runtime: BombersRuntime } }
    ).fuseBombers!.runtime;
    const room = runtime.roomState()!;
    const stats = room.world!.castles[room.ships.indexOf(runtime.self)]!.stats;
    return stats.rocketsFired + stats.ghostBombs;
  });
}

async function resumeFocus(page: Page, game: string, close: Close) {
  await openGameMenu(page);
  if (close === "escape") await page.keyboard.press("Escape");
  else
    await page
      .locator(".fui-game-menu-panel")
      .getByRole("button", { name: "BACK TO GAME", exact: true })
      .click();
  const play =
    game === "dice"
      ? ".dice-room"
      : game === "hook-havok"
        ? "#scene"
        : game === "fuse-lane"
          ? ".fl-game"
          : "canvas";
  // In the bar's menu the game resumes once the dialog has closed, a moment after the key or the click.
  const focused = await page
    .waitForFunction(
      (selector) => document.activeElement === document.querySelector(selector),
      play,
      { timeout: 5_000 },
    )
    .then(
      () => true,
      () => false,
    );
  assert.equal(focused, true, `${game}: ${close} returns focus to gameplay`);
}

async function fire(page: Page, bombersShots: number) {
  await page.keyboard.press("Space");
  await page.waitForFunction((shots) => {
    const runtime = (
      window as Window & { fuseBombers?: { runtime: BombersRuntime } }
    ).fuseBombers!.runtime;
    const room = runtime.roomState()!;
    const stats = room.world!.castles[room.ships.indexOf(runtime.self)]!.stats;
    return stats.rocketsFired + stats.ghostBombs > shots;
  }, bombersShots);
}

async function roll(page: Page) {
  await page.waitForFunction(() => {
    const roll = document.querySelector<HTMLButtonElement>(".dice-roll");
    return roll && !roll.disabled;
  });
  await page.keyboard.press("Space");
  await page.waitForFunction(
    () =>
      document.querySelector(".dice-die")?.getAttribute("aria-label") !==
      "No roll yet",
  );
}

async function hold(page: Page) {
  // A first roll can bust. When it leaves a total to bank, Enter must HOLD rather than reopen MENU.
  const hold = page.locator(".dice-hold");
  if (await hold.isEnabled()) {
    await page.keyboard.press("Enter");
    await page.waitForFunction(
      () => document.querySelector(".dice-total strong")?.textContent === "0",
    );
  } else await page.keyboard.press("Space");
}

async function moveKeeper(page: Page) {
  const before = await page.locator("#scene").evaluate((host) => {
    const scene = host as HTMLElement;
    const keepers = JSON.parse(scene.dataset.keepers!) as {
      id: string;
      x: number;
    }[];
    return keepers.find((keeper) => keeper.id === scene.dataset.playerId)!.x;
  });
  await page.keyboard.down("ArrowRight");
  await page.waitForFunction((x) => {
    const scene = document.querySelector<HTMLElement>("#scene")!;
    const keepers = JSON.parse(scene.dataset.keepers!) as {
      id: string;
      x: number;
    }[];
    return (
      keepers.find((keeper) => keeper.id === scene.dataset.playerId)!.x > x + 5
    );
  }, before);
  await page.keyboard.up("ArrowRight");
}

async function readyIfVisible(page: Page) {
  const ready = page.locator(".fl-ready");
  if ((await ready.isVisible()) && (await ready.isEnabled())) {
    await page.keyboard.press("Enter");
    await page.locator(".fl-briefing").waitFor({ state: "hidden" });
  }
}

async function checkAction(
  page: Page,
  game: string,
  close: Close,
  bombersShots: number,
) {
  if (game === "fuse-bombers") {
    await fire(page, bombersShots);

    return;
  }
  if (game === "dice" && close === "resume") {
    await roll(page);

    return;
  }
  if (game === "dice") {
    await hold(page);

    return;
  }
  if (game === "hook-havok") {
    await moveKeeper(page);

    return;
  }
  if (game === "fuse-lane") {
    await readyIfVisible(page);
  }
}

/** Close by both supported paths, then use gameplay keys without clicking the arena first. */
export async function checkKeyboardResume(
  page: Page,
  game: string,
): Promise<void> {
  for (const close of ["resume", "escape"] as const) {
    const bombersShots = game === "fuse-bombers" ? await waitForShots(page) : 0;
    if (game === "dice") await page.locator(".dice-roll").waitFor();
    await resumeFocus(page, game, close);
    await checkAction(page, game, close, bombersShots);
    await collapsed(page);
  }
}
