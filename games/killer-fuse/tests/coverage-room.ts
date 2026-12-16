import assert from "node:assert/strict";
import type { Page } from "playwright";
import { openTopMenu } from "../../../scripts/lib/top-menu.js";

export async function guide(page: Page) {
  const open = page.locator(".kf-how-open");
  await open.click();
  const dialog = page.locator(".kf-how[open]");
  await dialog
    .getByRole("heading", { name: "HOW TO PLAY", exact: true })
    .waitFor();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await open.evaluate((button) => button === document.activeElement));
}

export async function configure(host: Page, guest: Page) {
  await host
    .getByRole("button", { name: "Room settings", exact: true })
    .click();
  const dialog = host.getByRole("dialog", {
    name: "Room settings",
    exact: true,
  });
  // Each update starts from the last confirmed room, so wait for the other device to see it.
  for (const [name, key, value] of [
    ["kf-bots", "botLevel", "hard"],
    ["kf-map", "map", 1],
    ["kf-wins", "wins", 3],
  ] as const) {
    const control = dialog.locator(`input[name="${name}"][value="${value}"]`);
    await control.locator("..").click();
    for (const page of [host, guest]) {
      await page.waitForFunction(
        ({ key, value }) =>
          window.__killerFuse?.frame()?.settings[key] === value,
        { key, value },
      );
    }
    assert.ok(await control.isChecked());
  }
  await pageBack(host);
  const shared = host.getByRole("checkbox", { name: /^Shared TV/ });
  await shared.check();
  await host.locator(".kf-tv").waitFor();
  await guest.waitForFunction(
    () => window.__killerFuse?.frame()?.settings.display === true,
  );
  await shared.uncheck();
  await guest.waitForFunction(
    () => window.__killerFuse?.frame()?.settings.display === false,
  );
  await host.locator(".kf-tv").waitFor({ state: "hidden" });
}

async function pageBack(page: Page) {
  await page.keyboard.press("Escape");
  await page
    .getByRole("dialog", { name: "Room settings", exact: true })
    .waitFor({ state: "hidden" });
}

export async function requestSwap(host: Page, guest: Page) {
  await host.getByRole("button", { name: "ASK TO SWAP", exact: true }).click();
  await guest.getByRole("button", { name: "SWAP", exact: true }).waitFor();
  await host.getByRole("button", { name: "CANCEL", exact: true }).click();
  await guest
    .getByRole("button", { name: "ASK TO SWAP", exact: true })
    .waitFor();
}

export async function returnToLobby(page: Page) {
  await openTopMenu(page);
  await page
    .getByRole("button", { name: "Game controls", exact: true })
    .click();
  await page.getByRole("button", { name: "CONTROLS", exact: true }).click();
  await page
    .locator(".fui-game-menu-controls")
    .getByRole("button", { name: "Menu", exact: true })
    .click();
  await page.getByRole("button", { name: "BACK TO GAME", exact: true }).click();
  await page.locator(".fui-top-bar-menu[open]").waitFor({ state: "hidden" });
  await openTopMenu(page);
  await page
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await page.locator(".kf-room[data-screen=lobby] .kf-start").waitFor();
}

/** The guest can enter as an observer and then take a seat without reloading or retyping a name. */
export async function watchThenJoin(host: Page, guest: Page) {
  const join = guest.locator(".fui-slot-admission[open]");
  const slot = guest
    .locator(".fui-room-open-slot:visible")
    .getByRole("button", { name: "Join", exact: true })
    .first();
  await join.or(slot).first().waitFor();
  if (!(await join.isVisible())) await slot.click();
  await join.locator(".fui-name-input").fill("Guest");
  await join.getByRole("button", { name: "WATCH", exact: true }).click();
  const watching = (page: Page) => page.locator(".kf-watchers");
  for (const page of [host, guest]) {
    await watching(page).filter({ hasText: "Guest" }).waitFor();
    assert.equal(await watching(page).textContent(), "Watching: Guest");
  }
  await guest
    .getByRole("button", { name: "JOIN THE GAME", exact: true })
    .click();
  for (const page of [host, guest])
    await watching(page).waitFor({ state: "hidden" });
}
