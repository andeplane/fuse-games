import assert from "node:assert/strict";
import type { Page } from "playwright";
import { voice, close } from "../../../scripts/lib/voice-settings.js";

function seat(page: Page, name: string) {
  return page.locator(".fui-slot-occupant > .room-rider").filter({
    has: page.getByText(name, { exact: true }),
  });
}

async function riderDialog(host: Page, name: "Name" | "Avatar" | "Colour") {
  await host
    .locator(".room-rider-controls")
    .getByRole("button", { name: name.toUpperCase(), exact: true })
    .click();
  return host.getByRole("dialog", { name, exact: true });
}

async function rename(
  host: Page,
  phone: Page,
  names: { from: string; to: string },
) {
  const dialog = await riderDialog(host, "Name");
  const field = dialog.getByRole("textbox");
  assert.equal(await field.inputValue(), names.from);
  await field.fill(names.to);
  await dialog.getByRole("button", { name: "SAVE", exact: true }).click();
  for (const page of [host, phone]) {
    await seat(page, names.to).waitFor();
    assert.equal(await seat(page, names.from).count(), 0);
  }
}

async function chooseAvatar(host: Page, phone: Page) {
  const dialog = await riderDialog(host, "Avatar");
  const option = dialog
    .locator('.avatar-option:enabled[aria-pressed="false"]')
    .first();
  const avatar = await option.getAttribute("data-avatar-id");
  assert.ok(avatar);
  await option.click();
  for (const page of [host, phone])
    await seat(page, "Comet").locator(`[data-avatar-id="${avatar}"]`).waitFor();
}

async function chooseColour(host: Page, phone: Page) {
  const dialog = await riderDialog(host, "Colour");
  const taken = dialog.locator('.color-option.taken[title="Taken by Pilot"]');
  assert.equal(await taken.isDisabled(), true);
  await taken.locator(".owner-head").waitFor();
  const option = dialog
    .locator('.color-option:enabled[aria-pressed="false"]')
    .first();
  const colour = await option.getAttribute("data-rider-color");
  assert.ok(colour);
  await option.click();
  for (const page of [host, phone]) {
    await seat(page, "Comet")
      .and(page.locator(`[style*="${colour}"]`))
      .waitFor();
    assert.equal(
      await seat(page, "Comet").evaluate((el) =>
        (el as HTMLElement).style.getPropertyValue("--rider-color"),
      ),
      colour,
    );
  }
}

async function listenOnly(host: Page) {
  await voice(host);
  const panel = host.getByRole("region", { name: "Voice chat" });
  const action = (name: string) =>
    panel.getByRole("button", { name, exact: true });
  await action("LISTEN ONLY").click();
  await action("DEAFEN").click();
  assert.equal(await action("UNDEAFEN").getAttribute("aria-pressed"), "true");
  assert.equal(await action("UNMUTE MIC").isDisabled(), true);
  await action("UNDEAFEN").click();
  assert.equal(await action("DEAFEN").getAttribute("aria-pressed"), "false");
  await action("LEAVE VOICE").click();
  await action("LISTEN ONLY").waitFor();
  await close(host);
}

export async function checkRiderLobby(host: Page, phone: Page) {
  await rename(host, phone, { from: "Anchor", to: "Comet" });
  await chooseAvatar(host, phone);
  await chooseColour(host, phone);
  await rename(host, phone, { from: "Comet", to: "Anchor" });
  await listenOnly(host);
  console.log(
    "Both rosters reflect the host's new identity. Listen-only left voice before play.",
  );
}
