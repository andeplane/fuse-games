/** Shared-room checks for host and guest phone layouts and the landscape controller. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { resizeSmokeViewport } from "./browser.js";
import { openTopMenu } from "./top-menu.js";

async function checkPhoneActions(phone: Page, phoneCode: string) {
  const onScreen = async (
    label: string,
    locator: ReturnType<Page["locator"]>,
  ) => {
    await locator.scrollIntoViewIfNeeded();
    const r = await locator.boundingBox(),
      v = phone.viewportSize()!;
    assert.ok(
      r &&
        r.x >= -1 &&
        r.y >= -1 &&
        r.x + r.width <= v.width + 1 &&
        r.y + r.height <= v.height + 1,
      `${label} must be fully on screen at ${v.width}x${v.height}: ${JSON.stringify(r)}`,
    );
  };
  await phone.locator(".phone-lobby").waitFor();
  assert.equal(
    await phone.locator(".mobile-play").count(),
    0,
    "a host phone in the lobby is not the controller, seat or no seat",
  );
  assert.equal(
    await phone.locator(".mobile-rotate-gate").isVisible(),
    false,
    "no rotate gate",
  );
  assert.equal(
    await phone.locator(".fui-top-bar-toggle:visible").count(),
    1,
    "one menu button",
  );
  assert.equal(
    await phone.locator(".shared-room-code").first().textContent(),
    phoneCode,
  );
  // What the join form used to ask for is the action bar beside READY: who this rider is, and which side of
  // the room it is on. All of it has to fit a 320-wide phone.
  for (const label of ["READY", "NAME", "AVATAR", "COLOUR"])
    await onScreen(
      label,
      phone.getByRole("button", { name: label, exact: true }),
    );
  await onScreen(
    "SWAP TO SPECTATOR",
    phone.locator(".online-host > button.room-switch"),
  );
  await onScreen(
    "COPY LINK",
    phone.getByRole("button", { name: "COPY LINK", exact: true }),
  );
  // Every open slot offers Add AI; the first is as good as any.
  for (const action of ["Room settings", "Add AI"])
    await onScreen(
      action,
      phone.getByRole("button", { name: action, exact: true }).first(),
    );
  assert.equal(
    await phone
      .getByRole("button", { name: "TV VIEW", exact: true })
      .isVisible(),
    false,
    "a phone is never the TV: no TV VIEW in the phone lobby",
  );
}

async function checkPhoneHint(phone: Page) {
  // #142: the yellow hint is a line of its own in the room (it never paints over the QR card, the seats or the
  // rider's own buttons, and its text stays inside it), the head grid stays behind AVATAR, no truncated URL,
  // and ⛶ only where fullscreen exists.
  const hint = phone.locator(".room-lobby .online-notice"),
    hintBox = (await hint.boundingBox())!;
  assert.ok(
    hintBox.height >= 12 &&
      (await hint.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)),
    `lobby hint is a readable line: ${JSON.stringify(hintBox)}`,
  );
  for (const part of [
    ".room-qr-card",
    ".fui-room-open-slots",
    ".room-lobby-footer",
  ]) {
    const box = (await phone.locator(`.room-lobby ${part}`).boundingBox())!;
    assert.ok(
      hintBox.y + hintBox.height <= box.y + 1 ||
        box.y + box.height <= hintBox.y + 1,
      `lobby hint must not sit over ${part}: ${JSON.stringify({ hintBox, box })}`,
    );
  }
  assert.equal(
    await phone
      .getByRole("dialog", { name: "Avatar", exact: true })
      .isVisible(),
    false,
    "the head grid stays behind AVATAR rather than sitting open in the lobby",
  );
  assert.equal(
    await phone.locator(".online-controls").isVisible(),
    false,
    "no ◀ FIRE ▶ controls behind the lobby card",
  );
  assert.equal(
    await phone.locator(".room-qr-url").isVisible(),
    false,
    "no truncated join URL on a phone",
  );
}

async function checkFullscreen(phone: Page) {
  await openTopMenu(phone);
  await phone
    .getByRole("button", { name: "Player options", exact: true })
    .click();
  const fullscreen = phone.getByRole("button", {
    name: /^(?:EXIT )?FULLSCREEN$/,
  });
  const fullscreenState = await phone.evaluate(() => ({
    supported: Boolean(document.fullscreenEnabled),
    active: Boolean(document.fullscreenElement),
  }));
  assert.equal(
    await fullscreen.isVisible(),
    fullscreenState.supported,
    "fullscreen button only where fullscreen exists",
  );
  if (fullscreenState.supported)
    assert.equal(
      await fullscreen.textContent(),
      fullscreenState.active ? "EXIT FULLSCREEN" : "FULLSCREEN",
      "fullscreen action reflects the current state",
    );
  await phone.getByRole("button", { name: "Back", exact: true }).click();
  await phone.keyboard.press("Escape");
}

export async function checkPhoneLobby(phone: Page, phoneCode: string) {
  await checkPhoneActions(phone, phoneCode);
  await checkPhoneHint(phone);
  await checkFullscreen(phone);
}

export async function guestLobby(guest: Page, name: string) {
  // #134: a joined phone in the lobby is a lobby screen in every viewport and orientation — its rider row on screen, one menu, no rotate gate, no thirds. The thirds are checked once the race starts.
  const controlBounds = [];
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await resizeSmokeViewport(guest, viewport);
    await guest.locator(".phone-lobby").waitFor();
    assert.equal(
      await guest.locator(".mobile-play").count(),
      0,
      "the lobby is not the controller",
    );
    assert.equal(
      await guest.locator(".mobile-rotate-gate").isVisible(),
      false,
      "no rotate gate in the lobby",
    );
    const me = guest
      .locator(".fui-room-players")
      .getByText("QR guest", { exact: true });
    await me.scrollIntoViewIfNeeded();
    const rider = (await me.boundingBox())!;
    // Scroll offsets are whole pixels and layout is not, so a row scrolled into view can sit a fraction past any edge.
    assert.ok(
      rider.x >= -1 &&
        rider.y >= -1 &&
        rider.x + rider.width <= viewport.width + 1 &&
        rider.y + rider.height <= viewport.height + 1,
      `rider row must be on screen: ${JSON.stringify(rider)}`,
    );
    assert.equal(
      await guest.locator(".fui-top-bar-toggle:visible").count(),
      1,
      "one menu button in the lobby",
    );
    // The creator here drives the shared screen from a page that has taken no seat, so the room's own succession
    // hands its controls to the first rider as well as to that page (ADR 047 §9). The race still starts on the
    // ready votes rather than on either of them, so what the guest reads is the call to ready up.
    assert.match(
      (await guest.locator(".online-notice").textContent()) ?? "",
      /^Ready up/,
      "guest sees why it waits",
    );
    controlBounds.push({ viewport, rider });
    await guest.screenshot({
      path: `artifacts/shared-lobby-${name}-${viewport.width}.png`,
    });
  }
  return controlBounds;
}

export async function landscapePads(guest: Page, name: string) {
  const pads = await guest
    .locator(".online-controls button")
    .evaluateAll((buttons) =>
      buttons.map((b) => {
        const r = b.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    );
  const [leftPad, bombPad, rightPad] = pads;
  assert.ok(leftPad && bombPad && rightPad);
  assert.ok(leftPad.x < rightPad.x && rightPad.x < bombPad.x);
  assert.ok(Math.abs(bombPad.width - leftPad.width * 2) < 5);
  for (const pad of pads) {
    assert.ok(pad.y > 0 && pad.y + pad.height <= 390);
    assert.ok(pad.x >= 0 && pad.x + pad.width <= 844);
  }
  assert.equal(await guest.locator(".online-arena").isVisible(), false);
  assert.equal(
    await guest
      .locator(".mobile-control-hints")
      .evaluate((e) => getComputedStyle(e).animationName),
    "none",
  );
  await guest.screenshot({
    path: `artifacts/shared-landscape-pads-${name}.png`,
  });
}
