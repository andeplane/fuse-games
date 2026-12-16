import { adjustLaneLobby } from "./lib/fuse-lane-lobby.js";
import { startGameCoverage } from "./lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "./lib/main-menu.js";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import { startRoomService } from "./lib/server.js";

// The release harness supplies Vite and a room service. Standalone smoke uses the local build.
const coverageUrl = process.env.FUSE_GAME_COVERAGE_DIR
  ? process.env.ONLINE_URL
  : undefined;
if (process.env.FUSE_GAME_COVERAGE_DIR)
  assert.match(coverageUrl ?? "", /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/);
await mkdir("artifacts", { recursive: true });
const service = coverageUrl
  ? undefined
  : await startRoomService({
      logFile: "artifacts/fuse-lane-online-service.log",
    });
const base = coverageUrl ?? service!.url;
const browser = await chromium
  .launch(coverageUrl ? { channel: "chrome", headless: true } : undefined)
  .catch(async (error: unknown) => {
    await service?.stop();
    throw error;
  });
const collectors = new WeakMap<Page, () => Promise<void>>();
const errors: string[] = [];
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function page(viewport = DESKTOP): Promise<Page> {
  const context = await browser.newContext({ viewport });
  const result = await context.newPage();
  result.on("pageerror", (error) => errors.push(error.message));
  collectors.set(
    result,
    await startGameCoverage(result, { gameId: "fuse-lane" }),
  );
  return result;
}

async function finish(page: Page) {
  await collectors.get(page)!();
  await page.context().close();
}
/** A TV hosts without taking a seat. In device mode the host also plays. */
async function create(host: Page, mode: "devices" | "tv"): Promise<string> {
  await host.goto(`${base}fuse-lane/?mute`);
  await openPlayOptions(host);
  assert.equal(
    await host.getByRole("button", { name: "SHARED TV", exact: true }).count(),
    0,
    "the menu has no hosting options: Shared TV is the room's",
  );
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/[?&]room=/);
  const code = new URL(host.url()).searchParams.get("room")!;
  // The code is said once in the room, by the QR code.
  await host
    .locator(".fl-lobby .fui-room-code")
    .filter({ hasText: code })
    .waitFor();
  assert.equal(
    await host.getByText(code, { exact: true }).count(),
    1,
    "the room code is shown once",
  );
  if (mode === "tv") {
    await host.locator(".fl-shared-tv input").check();
    await host.locator(".fl-shared-tv .fui-room-tv-screen").waitFor();
  } else await takeHostSeat(host, "Host");
  return code;
}
async function join(
  phone: Page,
  { code, name }: { code: string; name: string },
): Promise<void> {
  await phone.goto(`${base}fuse-lane/?room=${code}&mute`);
  await takeHostSeat(phone, name);
  await phone.locator(".fui-roster-name").filter({ hasText: name }).waitFor();
}
async function running(target: Page, layout: string): Promise<void> {
  await target
    .locator(
      `.fl-room[data-phase="running"][data-part="week"][data-layout="${layout}"]`,
    )
    .waitFor();
}

async function openMatchMenu(target: Page): Promise<void> {
  await target
    .getByRole("button", { name: "Open game menu", exact: true })
    .click();
  await target
    .getByRole("button", { name: "Report · Ctrl+X", exact: true })
    .waitFor();
}
async function playAcrossDevices() {
  const host = await page();
  const guest = await page(PHONE);
  const code = await create(host, "devices");
  await adjustLaneLobby(host);
  await join(guest, { code, name: "Guest" });
  await host.getByRole("button", { name: "START MATCH", exact: true }).click();
  await running(host, "board");
  await running(guest, "board");
  // The match fills the screen: the app's bar is away, and the room's line stays quiet while all is well.
  await host.locator(".fl-top").waitFor({ state: "hidden" });
  assert.ok(
    await host.locator(".fl-status").isHidden(),
    "a healthy host sees no status warning",
  );
  await guest.getByRole("button", { name: "My status", exact: true }).click();
  await guest.getByText("Wearing: Casual · 6 weeks left").waitFor();
  await guest.locator(".fl-you .fl-close").click();
  await openMatchMenu(guest);
  await guest
    .getByRole("button", { name: "Game controls", exact: true })
    .click();
  await guest.getByRole("button", { name: "CONTROLS", exact: true }).click();
  await guest.locator(".fui-game-menu-controls .fui-controls-list").waitFor();
  await guest.keyboard.press("Escape");
  await guest.locator(".fui-game-menu-panel").waitFor({ state: "hidden" });
  await guest.locator(".fl-game:focus").waitFor();
  await host
    .getByRole("button", { name: "CALL IT A WEEK", exact: true })
    .click();
  await host.locator(".fl-waiting").waitFor();
  assert.match(await host.locator(".fl-waiting").innerText(), /Guest/);
  await guest
    .getByRole("button", { name: "CALL IT A WEEK", exact: true })
    .click();
  await host.locator('.fl-room[data-week="2"]').waitFor();
  await guest.locator('.fl-room[data-week="2"]').waitFor();
  await host.screenshot({ path: "artifacts/fuse-lane-devices.png" });
  await finish(host);
  await finish(guest);
}

async function playOnSharedTv() {
  const tv = await page();
  const first = await page(PHONE);
  const second = await page(PHONE);
  const sharedCode = await create(tv, "tv");
  await join(first, { code: sharedCode, name: "First" });
  await join(second, { code: sharedCode, name: "Second" });
  await tv.locator(".fui-roster-name").filter({ hasText: "Second" }).waitFor();
  assert.equal(
    await tv.locator(".fui-roster-name").count(),
    2,
    "the TV holds no seat",
  );
  await tv.getByRole("button", { name: "START MATCH", exact: true }).click();
  await running(tv, "tv");
  await running(first, "controller");
  await running(second, "controller");
  const display = await page();
  await display.goto(`${base}fuse-lane/?room=${sharedCode}&display=1&mute`);
  await running(display, "tv");
  await openMatchMenu(display);
  await finish(display);
  await openMatchMenu(tv);
  await tv.getByRole("button", { name: "Game controls", exact: true }).click();
  await tv.getByRole("button", { name: "CONTROLS", exact: true }).click();
  await tv
    .getByText(
      "Shared screen: watch here. Players use their own phones or devices.",
    )
    .waitFor();
  await tv.locator(".fui-game-menu-controls .fui-controls-list").waitFor();
  await tv.keyboard.press("Escape");
  await first.getByRole("button", { name: "FreshCo", exact: true }).click();
  await first.locator(".fl-panel:not([hidden])").waitFor();
  await first
    .locator(".fl-panel:not([hidden]) .fl-card:not([disabled])")
    .first()
    .waitFor();
  await first.reload();
  await running(first, "controller");
  await first.locator(".fl-panel:not([hidden])").waitFor();
  await first
    .locator(".fl-panel:not([hidden]) .fl-card:not([disabled])")
    .first()
    .waitFor();
  await first
    .locator(".fl-panel:not([hidden])")
    .screenshot({ path: "artifacts/fuse-lane-rejoined-phone.png" });
  await tv.screenshot({ path: "artifacts/fuse-lane-shared-tv.png" });
  await second
    .getByRole("button", { name: "CALL IT A WEEK", exact: true })
    .click();
  await first.locator(".fl-panel:not([hidden]) .fl-close").click();
  await first
    .getByRole("button", { name: "CALL IT A WEEK", exact: true })
    .click();
  await tv.locator('.fl-room[data-week="2"]').waitFor();
  await tv.getByText("GET READY · PHONE CONTROLS", { exact: true }).waitFor();
  for (const peer of [first, second, tv]) await collectors.get(peer)!();
}
try {
  await playAcrossDevices();
  await playOnSharedTv();
  assert.deepEqual(errors, [], "no browser exceptions");
  console.log(
    "Chromium: device room to week 2; shared TV + two phone viewports; shop refresh recovers mid-week; shared week 2; no page errors",
  );
} finally {
  try {
    await browser.close();
  } finally {
    await service?.stop();
  }
}
