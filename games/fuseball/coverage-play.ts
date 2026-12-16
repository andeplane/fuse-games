/** Exercise the real solo controls and a two-player room through the local coverage harness. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import {
  configureRoom,
  testPhonePad,
  endRoomMatch,
} from "./coverage-controls.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";

const ROOM_PARAM = "room";
const site = process.env.ONLINE_URL;
assert.ok(
  site && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(site),
  "Run with the local coverage harness",
);
const home = new URL("fuseball/?mute&probe&map=gridlock", site);
const DESKTOP = { width: 1120, height: 720 },
  PHONE = { width: 844, height: 390 };

interface Position {
  step: number;
  x?: number;
}
declare global {
  interface Window {
    __fuseballProbe?: Position;
  }
}

async function observe(page: Page, errors: string[]) {
  page.on("pageerror", (error) => errors.push(error.message));
  return startGameCoverage(page, { gameId: "fuseball" });
}

async function position(page: Page) {
  await page.locator('main[data-phase="play"]').waitFor();
  const snapshot = await page.waitForFunction(() => {
    const sample = window.__fuseballProbe;
    if (sample?.x !== undefined) return { x: sample.x, step: sample.step };
  });
  const point = await snapshot.jsonValue();
  assert.ok(point, "this page must be playing as a rider");
  return point;
}

async function chooseDuel(page: Page) {
  const panel = page.locator(".fb-landing-arena");
  await page
    .getByRole("button", { name: "Room settings", exact: true })
    .click();
  const duel = panel.locator('button[data-map="gridlock"]');
  const teams = panel.locator('button[data-map="mainframe"]');
  await panel.locator('button[data-size="2"]').click();
  assert.ok(await teams.isVisible(), "team mode lists Mainframe");
  assert.ok(await duel.isHidden(), "team mode hides duel maps");
  await panel.locator('button[data-size="1"]').click();
  await panel.locator('button[data-map="random"]').click();
  const seed = panel.getByLabel("Level seed", { exact: true });
  const apply = panel.getByRole("button", { name: "APPLY", exact: true });
  await seed.fill("4294967296");
  await apply.click();
  assert.equal(await seed.getAttribute("aria-invalid"), "true");
  await seed.fill("47");
  await apply.click();
  assert.equal(await seed.getAttribute("aria-invalid"), "false");
  await panel.getByRole("button", { name: "RE-ROLL", exact: true }).click();
  assert.notEqual(await seed.inputValue(), "47");
  await duel.click();
  assert.equal(await duel.getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
}

async function singlePlayer(page: Page) {
  await page.goto(home.href);
  await chooseDuel(page);
  await openPlayOptions(page, "single");
  const start = page.getByRole("button", {
    name: "PLAY SOLO WITH BOTS",
    exact: true,
  });
  if (await start.isVisible()) await start.click();
  const before = await position(page);
  assert.equal(await page.locator(".fb-arena-name").textContent(), "GRIDLOCK");
  await page.keyboard.down("ArrowRight");
  try {
    await page.waitForFunction(({ x, step }) => {
      const now = window.__fuseballProbe;
      return now?.x !== undefined && now.step > step && now.x > x;
    }, before);
  } finally {
    await page.keyboard.up("ArrowRight");
  }
}

async function playRoom(host: Page, phone: Page) {
  await host.goto(home.href);
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  await takeHostSeat(host, "Blue");
  await configureRoom(host);
  const invitation = new URL(host.url());
  invitation.searchParams.set("probe", "");
  invitation.searchParams.set("mute", "");
  await phone.goto(invitation.href);
  await takeHostSeat(phone, "Gold");
  const start = { name: "START MATCH", exact: true };
  await host.getByRole("button", start).click();
  await position(host);
  await position(phone);
  const room = invitation.searchParams.get(ROOM_PARAM);
  assert.ok(room);
  await phone.reload();
  await position(phone);
  assert.equal(new URL(phone.url()).searchParams.get(ROOM_PARAM), room);
  await position(host);
  await testPhonePad(phone);
  await endRoomMatch(host, phone);
}

async function captureRoom(host: Page, errors: string[]) {
  const captureHost = await startGameCoverage(host, { gameId: "fuseball" });
  const phone = await browser.newPage({
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
  });
  const capturePhone = await observe(phone, errors);
  await playRoom(host, phone);
  assert.deepEqual(errors, []);
  await captureHost();
  await capturePhone();
}

const browser = await launchSelected("chrome", { headless: true });
try {
  const errors: string[] = [];
  const host = await browser.newPage({ viewport: DESKTOP });
  const captureSolo = await observe(host, errors);
  await singlePlayer(host);
  // Preserve the landing page and solo match before navigating to the multiplayer room.
  await captureSolo();
  await captureRoom(host, errors);
} finally {
  await browser.close();
}
