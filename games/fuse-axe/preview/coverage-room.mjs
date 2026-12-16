import assert from "node:assert/strict";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  openPlayOptions,
  takeHostSeat,
} from "../../../scripts/lib/main-menu.js";
import { openTopMenu } from "../../../scripts/lib/top-menu.js";

const lobby = 'main[data-screen="lobby"]';
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function chooseSeat(host) {
  await takeHostSeat(host, "Ada");
  await button(host, "Sit here").first().click();
  const seats = host.locator(".fui-slot-occupant");
  await seats
    .nth(1)
    .getByText(/^Ada \(you\)$/i)
    .waitFor();
  await button(host, "Add AI").first().click();
  await seats.nth(0).locator(".fa-remove").click();
  await seats.nth(0).locator(".fa-remove").waitFor({ state: "detached" });
  assert.equal(await seats.nth(0).innerText(), "");
  await button(host, "Room settings").click();
  const settings = host.getByRole("dialog", { name: "Room settings" });
  await button(settings, "GORM").click();
  await host.locator('main[data-hero="gorm"]').waitFor();
  await button(settings, "Back").click();
}

async function openDisplay(host, errors) {
  await host.getByRole("checkbox", { name: /Shared TV/ }).check();
  const opened = host.waitForEvent("popup");
  await button(host, "OPEN TV SCREEN").click();
  const tv = await opened;
  tv.on("pageerror", (error) => errors.push(error.message));
  await tv.locator(lobby).waitFor();
  const room = new URL(host.url()).searchParams.get("room");
  assert.ok(room);
  const params = new URL(tv.url()).searchParams;
  assert.equal(params.get("room"), room);
  assert.equal(params.get("display"), "1");
  return tv;
}

async function playOnTv(host, tv) {
  await button(host, "START").click();
  const controller = host.locator(
    'main[data-stage="running"][data-screen="controller"]',
  );
  await controller.locator(".fa-dpad").waitFor();
  assert.match(
    await controller.locator(".fa-controller-head b").innerText(),
    /^P2 · Ada$/i,
  );
  assert.equal(
    await controller.locator(".fa-controller-head span").last().innerText(),
    "GORM",
  );
  await tv.locator('main[data-stage="running"][data-screen="play"]').waitFor();
  await tv.locator('img.fa-tv-qr[src^="data:image/"]').waitFor();
  assert.equal(await tv.locator(".fa-controller:visible").count(), 0);
  await openTopMenu(host);
  await button(host, "BACK TO LOBBY").click();
  await host.locator(lobby).waitFor();
  await tv.locator(lobby).waitFor();
  assert.equal(await host.locator(lobby).getAttribute("data-hero"), "gorm");
}

export async function checkSharedTv(browser, base) {
  const host = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  const errors = [];
  host.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(host, { gameId: "fuse-axe" });
  await host.goto(new URL("fuse-axe/?mute", base).href);
  await openPlayOptions(host);
  await button(host, "Host room").click();
  await host.locator(lobby).waitFor();
  await chooseSeat(host);
  const tv = await openDisplay(host, errors);
  try {
    await playOnTv(host, tv);
  } finally {
    await tv.close();
  }
  await openTopMenu(host);
  // Leaving replaces the document. Collect the host's room while it is still live.
  await finish();
  await button(host, "MAIN MENU").click();
  await host.locator(".fui-main-menu").waitFor();
  assert.equal(new URL(host.url()).searchParams.has("room"), false);
  assert.deepEqual(errors, []);
  console.log(
    "Fuse Axe shared TV: moved seats, removed a bot and kept the hero across play and lobby",
  );
}
