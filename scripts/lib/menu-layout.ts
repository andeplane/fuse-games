import assert from "node:assert/strict";
import type { Page } from "playwright";
import { openGameMenu, collapsed } from "./menu-keyboard.js";

/** The app's bar is where it is in the menus: every control inside the window, none cut off at an edge. */
export async function checkTopBarInWindow(
  page: Page,
  game: string,
): Promise<void> {
  const outside = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return [
      ...document.querySelectorAll<HTMLElement>(
        ".fui-top-bar button, .fui-top-bar a",
      ),
    ]
      .filter((node) => node.offsetParent !== null)
      .map((node) => ({ node, box: node.getBoundingClientRect() }))
      .filter(
        ({ box }) =>
          box.width > 0 && (box.left < 0 || box.right > width || box.top < 0),
      )
      .map(
        ({ node, box }) =>
          `${node.getAttribute("aria-label") ?? node.textContent?.trim()} at ${Math.round(box.left)}..${Math.round(box.right)} of ${width}`,
      );
  });
  assert.deepEqual(outside, [], `${game}: top bar controls inside the window`);
}

export async function checkSharedMenu(page: Page): Promise<void> {
  const menu = page.locator(".fui-game-menu");
  const trigger = menu.locator(".fui-game-menu-trigger");
  await openGameMenu(page);
  assert.equal(await trigger.getAttribute("aria-expanded"), "true");
  const panel = menu.locator(".fui-game-menu-panel");
  await panel
    .getByRole("button", { name: "BACK TO GAME", exact: true })
    .waitFor();
  await panel.getByRole("button", { name: "CONTROLS", exact: true }).click();
  const controls = panel.locator(".fui-game-menu-controls");
  assert.ok(
    (await controls.locator(".fui-controls-row").count()) > 0,
    "controls list is populated",
  );
  await controls.getByRole("button", { name: "Menu", exact: true }).click();
  await page.keyboard.press("Escape");
  await collapsed(page);
  await openGameMenu(page);
  await panel
    .getByRole("button", { name: "BACK TO GAME", exact: true })
    .click();
  await collapsed(page);
  // Read the normal navigation through the same menu; it is absent where no lobby exists.
  await openGameMenu(page);
  const lobby = panel.getByRole("button", {
    name: "BACK TO LOBBY",
    exact: true,
  });
  if (await lobby.isVisible()) {
    await lobby.click();
    await collapsed(page);
    await page.waitForFunction(() =>
      [...document.querySelectorAll<HTMLElement>(".fui-round-controls")].every(
        (guide) => guide.hidden,
      ),
    );
  } else {
    await panel
      .getByRole("button", { name: "BACK TO GAME", exact: true })
      .click();
  }
}

export async function checkRidersMenu(page: Page): Promise<void> {
  // Keyboard controls is an entry of the bar's menu.
  await page
    .getByRole("button", { name: "Open game menu", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Keyboard controls", exact: true })
    .click();
  const help = page.getByRole("dialog");
  await help.getByText("Driving", { exact: true }).waitFor();
  await help.getByRole("button", { name: "Back", exact: true }).click();
  await page
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await page.locator(".fui-round-controls").waitFor({ state: "hidden" });
}
