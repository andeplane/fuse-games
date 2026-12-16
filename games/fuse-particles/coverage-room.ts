import assert from "node:assert/strict";
import type { Page } from "playwright";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";

export async function hostRoom(page: Page, base: string) {
  await page.goto(new URL("fuseparticles/?mute", base).href);
  await openPlayOptions(page);
  await page.getByRole("button", { name: "Host room", exact: true }).click();
  await page.waitForURL((url) => url.searchParams.has("room"));
  await takeHostSeat(page, "Ada");
  const room = page.locator(".fuseParticles-lobby");
  await room.locator(".fui-roster-name", { hasText: "Ada" }).waitFor();
  const start = room.locator(".fuseParticles-start");
  assert.equal(await start.isDisabled(), true);
  const tv = page.getByRole("checkbox", { name: /Shared TV/ });
  await tv.check();
  const openScreen = page.getByRole("button", {
    name: "OPEN TV SCREEN",
    exact: true,
  });
  await openScreen.waitFor();
  await tv.uncheck();
  await openScreen.waitFor({ state: "hidden" });

  const add = page.getByRole("button", { name: "Add AI", exact: true }).first();
  await add.click();
  await room.locator(".fui-slot-occupant .fui-roster-name").nth(1).waitFor();
  await room.locator(".fuseParticles-start:enabled").waitFor();
  await start.click();
  const arena = page.locator(".fp-arena--fill");
  await arena.locator(".fp-arena__team--own").waitFor();
  assert.equal(await arena.locator(".fp-arena__team:visible").count(), 2);
}
