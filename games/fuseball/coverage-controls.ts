import assert from "node:assert/strict";
import type { Page } from "playwright";
import { openTopMenu } from "../../scripts/lib/top-menu.js";

const lobby = 'main[data-screen="lobby"]';
const stick = ".fb-touch .fb-stick";

// A room with one rider can change teams, move seats, or fill the other seat with a bot.
export async function configureRoom(host: Page) {
  const room = host.locator(lobby);
  const cyan = room.locator('.fui-room-open-slot[data-slot="0"]');
  const pink = room.locator('.fui-room-open-slot[data-slot="1"]');
  const occupied = ".fui-slot-occupant > [data-slot]";
  await cyan.locator(occupied).waitFor();
  await room.locator('.fb-mode[data-size="2"]').click();
  await room.locator('.fb-mode[data-size="2"][aria-pressed="true"]').waitFor();
  await room.locator(".fb-switch-side").click();
  await pink.locator(occupied).waitFor();
  await cyan.getByRole("button", { name: "Sit here" }).click();
  await cyan.locator(occupied).waitFor();
  await room.locator('.fb-mode[data-size="1"]').click();
  await room.locator('.fb-mode[data-size="1"][aria-pressed="true"]').waitFor();
  await pink.getByRole("button", { name: "Add AI" }).click();
  await pink.locator(".fb-remove").click();
  await pink.getByRole("button", { name: "Sit here" }).waitFor();
  assert.equal(await room.locator(".fui-slot-occupied").count(), 1);
  const tv = room.locator(".fb-tv-option");
  await tv.locator("input").check();
  await tv.locator(".fb-tv").waitFor();
  await tv.locator("input").uncheck();
  await tv.locator(".fb-tv").waitFor({ state: "hidden" });
}

export async function testPhonePad(phone: Page) {
  const pad = phone.locator(stick);
  await phone.locator(".fb-touch .fb-jump").tap();
  const box = await pad.boundingBox();
  assert.ok(box);
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await phone.mouse.move(x, y);
  await phone.mouse.down();
  try {
    await phone.locator(stick + ".held").waitFor();
    // The drag can leave the stick. Capture must retain it until the button is released.
    await phone.mouse.move(x + box.width, y);
    const displacement = await pad
      .locator(".fb-stick-knob")
      .evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).m41);
    assert.ok(displacement > 0);
  } finally {
    await phone.mouse.up();
  }
  await phone.locator(stick + ":not(.held)").waitFor();
  // The knob eases back on release.
  await phone.waitForFunction((selector) => {
    const knob = document.querySelector(selector);
    return knob && new DOMMatrix(getComputedStyle(knob).transform).m41 === 0;
  }, stick + " .fb-stick-knob");
}

export async function endRoomMatch(host: Page, phone: Page) {
  await openTopMenu(host);
  await host
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  for (const page of [host, phone]) {
    await page.locator(lobby).waitFor();
    assert.ok(await page.locator(stick).isHidden());
    assert.equal(await page.locator(".fb-start").isVisible(), page === host);
  }
}
