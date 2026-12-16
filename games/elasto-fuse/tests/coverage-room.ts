import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  openPlayOptions,
  takeHostSeat,
} from "../../../scripts/lib/main-menu.js";
import { startRoomService } from "../../../scripts/lib/server.js";

const seat = (page: Page, index: number) =>
  page.locator(`.fui-room-open-slot[data-slot="${index}"]`);
const picker = (page: Page, name: string) =>
  page.getByRole("combobox", { name, exact: true });
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function joinRoom(host: Page, guest: Page, home: URL) {
  await host.goto(home.href);
  await openPlayOptions(host);
  await button(host, "Host room").click();
  await host.waitForURL(/room=/);
  await takeHostSeat(host, "Ada");
  await seat(host, 0).getByText("Ada (you)", { exact: true }).waitFor();
  await guest.goto(host.url());
  await seat(guest, 0).getByText("Ada", { exact: true }).waitFor();
  await takeHostSeat(guest, "Bo");
  await seat(host, 1).getByText("Bo", { exact: true }).waitFor();

  // Keep identity when the host moves behind the guest in rider order.
  await seat(host, 2).getByRole("button", { name: "Sit here" }).click();
  await seat(guest, 2).getByText("Ada", { exact: true }).waitFor();
  await seat(host, 0).getByRole("button", { name: "Sit here" }).waitFor();
}

async function chooseSeries(host: Page, guest: Page) {
  const levels = "Levels per match";
  const order = "Race order";
  assert.equal(await picker(guest, levels).isDisabled(), true);
  assert.equal(await picker(guest, order).isDisabled(), true);
  assert.equal(await button(guest, "START RACE").isVisible(), false);
  await picker(host, levels).selectOption("5");
  await picker(guest, levels)
    .locator('option[value="5"]:checked')
    .waitFor({ state: "attached" });
  await picker(host, order).selectOption("random");
  await picker(guest, "Starting level").waitFor({ state: "hidden" });
  assert.equal(await picker(guest, order).inputValue(), "random");
  await picker(host, order).selectOption("consecutive");
  await picker(guest, "Starting level").waitFor();
  assert.equal(await picker(guest, levels).inputValue(), "5");
}

async function startSharedRace(host: Page, guest: Page, tv: Page) {
  await host.getByRole("checkbox", { name: /^Shared TV/ }).check();
  await button(host, "OPEN TV SCREEN").waitFor();
  const url = new URL(host.url());
  url.searchParams.set("display", "1");
  await tv.goto(url.href);
  await seat(tv, 2).getByText("Ada", { exact: true }).waitFor();
  assert.equal(await tv.locator(".fui-slot-occupied").count(), 2);
  await button(host, "START RACE").click();
  await tv.locator('.ef-room[data-phase="racing"] .ef-canvas').waitFor();
  await host
    .locator(".ef-controller-head b")
    .filter({ hasText: "Ada" })
    .waitFor();
  await guest
    .locator(".ef-controller-head b")
    .filter({ hasText: "Bo" })
    .waitFor();
  assert.equal(await host.locator(".ef-stage").isVisible(), false);
  assert.equal(await tv.locator(".ef-controller").isVisible(), false);
}

async function checkController(host: Page) {
  await host.bringToFront();
  const gas = host.locator(".ef-controller-pads .ef-pad-gas");
  const held = host.locator(".ef-controller-pads .ef-pad-gas.held");
  await gas.hover();
  await host.mouse.down();
  await held.waitFor();
  await host.mouse.move(1, 1);
  assert.equal(
    await held.count(),
    1,
    "dragging off a captured pad keeps gas held",
  );
  await host.mouse.up();
  assert.equal(await held.count(), 0, "releasing outside the pad lets go");

  await gas.hover();
  await host.mouse.down();
  await held.waitFor();
  await host.keyboard.press("Escape");
  await button(host, "BACK TO LOBBY").waitFor();
  assert.equal(
    await held.count(),
    0,
    "opening the menu releases gas before pointer up",
  );
  await host.mouse.up();
  await button(host, "BACK TO LOBBY").click();
}

async function drive(browser: Browser, browserUrl: string) {
  const page = () =>
    newSmokePage(browser, { viewport: { width: 1280, height: 800 } }, 30_000);
  const host = await page(),
    guest = await page(),
    tv = await page();
  const devices = [host, guest, tv];
  const errors: string[] = [];
  for (const device of devices)
    device.on("pageerror", (error) => errors.push(error.message));
  const stops = await Promise.all(
    devices.map((page) => startGameCoverage(page, { gameId: "elasto-fuse" })),
  );
  await joinRoom(host, guest, new URL("elastofuse/?mute", browserUrl));
  await chooseSeries(host, guest);
  await startSharedRace(host, guest, tv);
  await checkController(host);
  for (const page of devices) {
    await page.locator('.ef-room[data-screen="lobby"]').waitFor();
    assert.equal(await picker(page, "Levels per match").inputValue(), "5");
  }
  assert.deepEqual(errors, []);
  for (const stop of stops) await stop();
}

const online = process.env.ONLINE_URL;
const service = online ? undefined : await startRoomService();
try {
  await using browser = await launchBrowser("chrome", {
    headless: true,
    args: ["--mute-audio"],
  });
  await drive(browser, online ?? service!.url);
  console.log(
    "Elasto Fuse shared race passed host settings, rider order, TV and controller release",
  );
} finally {
  await service?.stop();
}
