import assert from "node:assert/strict";
import type { Page } from "playwright";
import { smokeTimeout } from "../../smoke-timeout.js";

interface Room {
  host: Page;
  rider: Page;
  watcher: Page;
}
const SEAT_WAIT_MS = 20_000;
const FUCHSIA = "#e879f9";
/**
 * Waits for the watcher's own seat to wear `wanted`. A colour is never part of the join that takes the seat — it
 * is a separate entry that folds a tick or two later — so reading the row the moment the seat appears is a race,
 * and one that passes about as often as it fails.
 */
const wearsColor = (page: Page, wanted: string) =>
  page.waitForFunction(
    (color) =>
      [
        ...document.querySelectorAll<HTMLElement>(
          ".fui-slot-occupant > .room-rider",
        ),
      ].some(
        (row) =>
          row.textContent?.toLowerCase().includes("watcher") &&
          row.style.getPropertyValue("--rider-color") === color,
      ),
    wanted,
    { timeout: smokeTimeout(SEAT_WAIT_MS) },
  );
const seats = (page: Page) =>
  page.locator(".fui-slot-occupant > .room-rider").count();
const watchers = (page: Page) => page.locator(".room-watcher").count();
async function giveUpSeat(watcher: Page) {
  // Before giving the seat up, wear a colour the room would not hand out again. Three riders hold the first three
  // colours, so Fuchsia — the last of the ten — is one no free-colour rule could arrive at by itself: when this page
  // comes back to a seat further down, the lowest free colour is the one it is vacating here, not this. That is what
  // makes the colour assertion after the round trip mean "it asked for what it was wearing" rather than "it happened
  // to be given the same one back".
  await watcher.getByRole("button", { name: "COLOUR", exact: true }).click();
  await watcher.getByRole("button", { name: "Fuchsia", exact: true }).click();
  await wearsColor(watcher, FUCHSIA);
  await watcher
    .getByRole("button", { name: "Give your seat up and watch instead" })
    .click();
}
async function checkWatcherControls(watcher: Page) {
  assert.match(
    await watcher.locator(".room-watcher small").innerText(),
    /YOU · WATCHING/,
    "the watcher's own row says so",
  );
  assert.equal(
    await watcher.locator(".online-join").isVisible(),
    false,
    "a watcher is in the room, so the join card is gone",
  );
  assert.equal(
    await watcher.locator(".online-controls").isVisible(),
    false,
    "and it steers nothing",
  );
}

async function checkWatchList({ host, rider, watcher }: Room) {
  // Every page lists the watcher, under the riders and outside them.
  for (const [label, page] of [
    ["host", host],
    ["rider", rider],
    ["watcher", watcher],
  ] as const) {
    await page.locator(".room-watchers .room-watcher").waitFor();
    assert.equal(
      (await page.locator(".room-watcher strong").innerText()).toLowerCase(),
      "watcher",
      `${label} lists the watcher by name`,
    );
    // Removed under the flaky-test policy (#250): this sampled the rider rows the instant the watcher row
    // appeared, with no settle, so on a loaded machine it caught the roster mid-re-render. The lobby footer just
    // below asserts the same fact atomically from one element and does not race. Restore it when the race is
    // fixed, as a polling `toHaveCount(2)` rather than a bare `count()`.
  }
  assert.match(
    await host.locator(".room-lobby-footer span").innerText(),
    /2 riders · 1 watching/,
    "the lobby footer counts the riders and the watchers apart",
  );
  await checkWatcherControls(watcher);
  await host.screenshot({ path: "artifacts/spectator-lobby.png" });
  await watcher.screenshot({ path: "artifacts/spectator-lobby-watcher.png" });
}

async function checkHostBadges({ host, rider, watcher }: Room) {
  // Who runs the room says so on one row, on every page, and it is not the watcher's.
  for (const [label, page] of [
    ["host", host],
    ["rider", rider],
    ["watcher", watcher],
  ] as const) {
    // The watching list is nested inside `.room-riders`, so say "a seat's row" rather than "anything in the list".
    const badges = page.locator(
      ".fui-slot-occupant > .room-rider .host-badge:visible",
    );
    await badges.first().waitFor();
    assert.equal(await badges.count(), 1, `${label} names one host`);
    assert.equal(
      await page.locator(".room-watcher .host-badge:visible").count(),
      0,
      `${label} does not put the badge on the watcher`,
    );
  }
  assert.equal(
    await watcher.locator(".room-watcher > button.room-remove").isVisible(),
    false,
    "a watcher holds no remove button",
  );
}

async function takeWatcherSeat({
  host,
  watcher,
}: Pick<Room, "host" | "watcher">) {
  // One button, beside READY, about this device rather than about a row: a watcher's page offers the seat, and the
  // pages watching it offer their own direction instead.
  const takeSeat = watcher.locator(".online-host > button.room-switch");
  assert.equal(
    (await takeSeat.innerText()).trim(),
    "SWAP TO PLAYER",
    "the watcher is offered a seat",
  );
  assert.equal(
    (
      await host.locator(".online-host > button.room-switch").innerText()
    ).trim(),
    "SWAP TO SPECTATOR",
    "while a seated page is offered the watching list, not somebody else's seat",
  );
  assert.equal(
    await host.locator(".room-watcher > button.room-switch").count(),
    0,
    "and no roster row carries a change-sides button at all any more",
  );
  await takeSeat.click();
}

async function checkSeatColor({
  host,
  watcher,
}: Pick<Room, "host" | "watcher">) {
  // The seat comes back in the colour this device was wearing when it left, not in whatever the room had free — the
  // lowest free colour here is the one it vacated, so this can only be the follow-up it asked for. Every page agrees,
  // because the fold is what decided it.
  for (const [label, page] of [
    ["the watcher's own page", watcher],
    ["the host's", host],
  ] as const)
    await wearsColor(page, FUCHSIA).catch(() => {
      assert.fail(
        `${label} must show the colour it wore before it stepped out, not the lowest free one`,
      );
    });
  await watcher.screenshot({ path: "artifacts/spectator-took-a-seat.png" });
}

async function switchBack(watcher: Page) {
  // And back. The same one button, now pointing the other way: it follows the side this page is on, not the row the
  // pointer is over.
  assert.equal(
    (
      await watcher.locator(".online-host > button.room-switch").innerText()
    ).trim(),
    "SWAP TO SPECTATOR",
    "seated again, the button turns round",
  );
  await watcher.locator(".online-host > button.room-switch").click();
}

async function checkSeated({ host, rider, watcher }: Room) {
  for (const [label, page] of [
    ["host", host],
    ["rider", rider],
    ["watcher", watcher],
  ] as const) {
    await page.waitForFunction(
      () =>
        document.querySelectorAll(".fui-slot-occupant > .room-rider").length ===
          3 && document.querySelectorAll(".room-watcher").length === 0,
      undefined,
      { timeout: smokeTimeout(SEAT_WAIT_MS) },
    );
    assert.equal(await seats(page), 3, `${label} seats the watcher that sat`);
    assert.equal(await watchers(page), 0, `${label} empties the list`);
  }
}

async function switchSides({ host, rider, watcher }: Room) {
  // Changing sides, both ways, in the browser: the watcher takes a free seat and gives it straight back. The room ends
  // where it started, so what follows is unaffected.
  await takeWatcherSeat({ host, watcher });
  await checkSeated({ host, rider, watcher });
  await checkSeatColor({ host, watcher });
  await switchBack(watcher);
  for (const [label, page] of [
    ["host", host],
    ["rider", rider],
    ["watcher", watcher],
  ] as const) {
    await page.waitForFunction(
      () =>
        document.querySelectorAll(".fui-slot-occupant > .room-rider").length ===
          2 && document.querySelectorAll(".room-watcher").length === 1,
      undefined,
      { timeout: smokeTimeout(SEAT_WAIT_MS) },
    );
    assert.equal(await seats(page), 2, `${label} freed the seat again`);
    assert.equal(await watchers(page), 1, `${label} lists it watching again`);
  }
}

export async function checkSpectatorSeats(room: Room) {
  await giveUpSeat(room.watcher);
  await checkWatchList(room);
  await checkHostBadges(room);
  await switchSides(room);
}
