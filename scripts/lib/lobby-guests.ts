import assert from "node:assert/strict";
import type { Browser, Page, Locator } from "playwright";
import { checkGameMenu } from "./check-game-menu.js";
import { topMenuToggle } from "./top-menu.js";

interface Visit {
  page: Page;
  room: Locator;
  browser: Browser;
  game: string;
  base: string;
}
async function openCraftMotionPreference(page: Page) {
  await (await topMenuToggle(page)).click();
  await page.getByRole("button", { name: /^player options$/i }).click();
  return page.getByRole("checkbox", { name: /reduced motion/i });
}

async function openVolleyHelp(page: Page) {
  const guide = page.getByRole("dialog", { name: "How to play" });
  await page
    .locator(".fui-room-head")
    .getByRole("button", { name: "How to play", exact: true })
    .click();
  await guide.getByText("A D / ← →", { exact: true }).waitFor();
  await guide.getByText("W / ↑ / SPACE", { exact: true }).waitFor();
  await guide.getByText("JUMP", { exact: true }).waitFor();
  await guide.getByText(/A fourth touch is a fault/).waitFor();
  return guide;
}

export async function checkVolleyHelp({ page, room, browser, base }: Visit) {
  const guide = await openVolleyHelp(page);
  await guide.getByRole("button", { name: "Back" }).click();
  await guide.waitFor({ state: "hidden" });
  const guestContext = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  try {
    const guest = await guestContext.newPage();
    const invite = new URL("fusevolley/?mute", base);
    invite.searchParams.set(
      "room",
      (await room.locator(".fui-room-code").innerText()).trim(),
    );
    await guest.goto(invite.href);
    const guestGuide = await openVolleyHelp(guest);
    await guest.keyboard.press("Escape");
    await guestGuide.waitFor({ state: "hidden" });
  } finally {
    await guestContext.close();
  }
}

async function compareMotion(page: Page, guest: Page, game: string) {
  await guest.locator(".fui-room-layout").waitFor();
  await checkGameMenu(guest, game);
  const hostMotion = await openCraftMotionPreference(page);
  const before = await hostMotion.isChecked();
  const guestMotion = await openCraftMotionPreference(guest);
  await guestMotion.setChecked(!before);
  await guest.reload();
  await guest.locator(".fui-room-layout").waitFor();
  assert.equal(
    await (await openCraftMotionPreference(guest)).isChecked(),
    !before,
    "guest device remembers its choice after reload",
  );
  assert.equal(
    await hostMotion.isChecked(),
    before,
    "guest motion preference is independent of host",
  );
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}

export async function checkGuestPreferences({
  page,
  room,
  browser,
  base,
  game,
}: Visit) {
  const guestContext = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  try {
    const guest = await guestContext.newPage();
    const invite = new URL("fusecraft/", base);
    invite.searchParams.set(
      "room",
      (await room.locator(".fui-room-code").innerText()).trim(),
    );
    invite.searchParams.set("mute", "");
    await guest.goto(invite.href);
    await compareMotion(page, guest, game);
  } finally {
    await guestContext.close();
  }
}

async function compareReadiness(room: Locator, guest: Page) {
  const guestRoom = guest.locator(".fui-room-layout");
  await guestRoom
    .locator('.fui-room-open-slot[data-slot="0"]')
    .getByRole("button", { name: "Join", exact: true })
    .click();
  const form = guestRoom.locator("dialog[open]");
  await form
    .locator('input:not([type="checkbox"]):not([type="radio"])')
    .first()
    .fill("Ready Tester");
  await form.getByRole("button", { name: /^Join(?: as player)?$/i }).click();
  const ready = guestRoom.locator(".fui-room-head").getByRole("button", {
    name: "READY",
    exact: true,
  });
  await ready.waitFor();
  const hostStart = room.locator(".fui-room-head .fm-start");
  await room.locator(".fm-start:disabled").waitFor();
  assert.equal(await ready.getAttribute("aria-pressed"), "false");
  await ready.click();
  const pressed = guestRoom.getByRole("button", {
    name: "READY ✓",
    exact: true,
  });
  await pressed.waitFor();
  assert.equal(await pressed.getAttribute("aria-pressed"), "true");
  await room.locator(".fm-start:enabled").waitFor();
  assert.ok(await hostStart.isEnabled());
  await pressed.click();
  await ready.waitFor();
  await room.locator(".fm-start:disabled").waitFor();
}

export async function checkGuestReadiness({ room, browser, base }: Visit) {
  const guestContext = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  try {
    const guest = await guestContext.newPage();
    const invite = new URL("fusemania/", base);
    invite.searchParams.set(
      "room",
      (await room.locator(".fui-room-code").innerText()).trim(),
    );
    invite.searchParams.set("mute", "");
    await guest.goto(invite.href);
    await compareReadiness(room, guest);
  } finally {
    await guestContext.close();
  }
  await room.locator(".fm-start:enabled").waitFor();
}
