/** Run against the local release harness. Observe the Riders benchmark feed without changing game state. */
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";
import { readyRoom } from "../../scripts/lib/ready-room.js";
import { ridersPageUrl } from "../../scripts/lib/riders-url.js";
import { openTopMenu } from "../../scripts/lib/top-menu.js";
import { smokeTimeout } from "../../scripts/smoke-timeout.js";
import { checkRiderLobby } from "./tests/coverage-lobby.js";

const site = process.env.ONLINE_URL;
assert.ok(
  site && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(site),
  "Use the local coverage server",
);
const base = ridersPageUrl(site);
const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 844, height: 390 };
const FINISH_TIMEOUT_MS = 120_000;

interface Snapshot {
  kind: "snapshot";
  playerId: string;
  authorityScope: string;
  tick: number;
  phase: string;
  players: { id: string; angle: number; heldMotion?: { left: boolean } }[];
}

async function observe(page: Page, name: string, errors: string[]) {
  page.on("pageerror", (e) => errors.push(name + ": " + e.message));
  await page.addInitScript((rider) => {
    localStorage.setItem("fuse-riders-player-name", rider);
    window.addEventListener("fuse-benchmark", (event) => {
      const detail = (event as CustomEvent<Snapshot>).detail;
      if (detail.kind === "snapshot")
        Reflect.set(window, "ridersSnapshot", detail);
    });
  }, name);
  return startGameCoverage(page, { gameId: "fuse-riders" });
}

async function steerSolo(page: Page) {
  await page.goto(
    new URL("?solo=1&mute&benchmark=1&renderer=phaser-canvas", base).href,
  );
  const start = await page.waitForFunction(() => {
    const state = Reflect.get(window, "ridersSnapshot") as Snapshot | undefined;
    if (state?.phase !== "playing") return;
    const rider = state.players.find((p) => p.id === state.playerId);
    if (rider)
      return {
        tick: state.tick,
        angle: rider.angle,
        scope: state.authorityScope,
      };
  });
  const before = await start.jsonValue();
  assert.ok(before);
  await page.keyboard.down("ArrowLeft");
  try {
    await page.waitForFunction(({ tick, angle, scope }) => {
      const state = Reflect.get(window, "ridersSnapshot") as Snapshot;
      const rider = state.players.find((p) => p.id === state.playerId);
      return (
        state.authorityScope === scope &&
        state.phase === "playing" &&
        state.tick > tick &&
        rider?.heldMotion?.left &&
        rider.angle !== angle
      );
    }, before);
  } finally {
    await page.keyboard.up("ArrowLeft");
  }
  await page.waitForFunction((scope) => {
    const state = Reflect.get(window, "ridersSnapshot") as Snapshot;
    return (
      state.authorityScope === scope &&
      state.players.find((p) => p.id === state.playerId)?.heldMotion?.left ===
        false
    );
  }, before.scope);
  console.log(
    "Solo steering changed the heading and releasing the key cleared the turn",
  );
}

async function createRoom(host: Page) {
  await host.goto(new URL("?mute", base).href);
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  await takeHostSeat(host, "Anchor", { autoSeat: true });
  const settings = host.getByRole("button", {
    name: "Room settings",
    exact: true,
  });
  await settings.click();
  await host.getByLabel("Match length").fill("1");
  await host.getByRole("button", { name: "Back", exact: true }).click();
  await openTopMenu(host);
  await host
    .getByRole("button", { name: "Keyboard controls", exact: true })
    .click();
  await host.getByText("Driving", { exact: true }).waitFor();
  await host.getByRole("button", { name: "Back", exact: true }).click();
  return host.url();
}

async function playMatch(host: Page, phone: Page) {
  const invitation = new URL(await createRoom(host));
  invitation.searchParams.set("benchmark", "1");
  invitation.searchParams.set("mute", "");
  invitation.searchParams.set("renderer", "phaser-canvas");
  await phone.goto(invitation.href);
  for (const page of [host, phone]) {
    const seats = page.locator(".fui-room-players .fui-slot-occupant");
    for (const name of ["Anchor", "Pilot"])
      await seats.getByText(name, { exact: true }).waitFor();
  }
  await checkRiderLobby(host, phone);
  await readyRoom(host);
  await phone.locator(".mobile-play").waitFor();
  const players = await phone.waitForFunction(() => {
    const state = Reflect.get(window, "ridersSnapshot") as Snapshot | undefined;
    if (state?.phase === "playing") return state.players.map((p) => p.id);
  });
  assert.equal(
    (await players.jsonValue())?.length,
    2,
    "both human riders joined the same race",
  );
  for (const page of [host, phone]) {
    const recap = page.getByRole("dialog", {
      name: "Match results",
      exact: true,
    });
    await recap.waitFor({ timeout: smokeTimeout(FINISH_TIMEOUT_MS) });
    await recap
      .getByRole("button", { name: "READY FOR REMATCH", exact: true })
      .first()
      .waitFor();
  }
  await readyRoom(host);
  for (const page of [host, phone]) {
    await page
      .getByRole("dialog", { name: "Match results", exact: true })
      .waitFor({ state: "hidden" });
  }
  console.log(
    "Desktop and phone reached the results of their shared race and voted to restart",
  );
}

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
  args: ["--mute-audio"],
});
try {
  const errors: string[] = [];
  const host = await browser.newPage({ viewport: DESKTOP });
  const captureSolo = await observe(host, "Anchor", errors);
  await steerSolo(host);
  await captureSolo();
  const captureHost = await startGameCoverage(host, { gameId: "fuse-riders" });
  const phone = await browser.newPage({
    viewport: PHONE,
    isMobile: true,
    hasTouch: true,
  });
  const capturePhone = await observe(phone, "Pilot", errors);
  await playMatch(host, phone);
  assert.deepEqual(errors, []);
  await captureHost();
  await capturePhone();
} finally {
  await browser.close();
}
