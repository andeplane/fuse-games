import { startGameCoverage } from "./lib/game-browser-coverage.js";
import assert from "node:assert/strict";
import { chromium, type Page } from "playwright";
import { openTopMenu } from "./lib/top-menu.js";

// N browsers play one online Versus room through the local room service
// (`pnpm dev`, port 8787): create, join by link, pick the map, start, grow
// every network, then return to the lobby.
//   tsx scripts/fuse-craft-versus-smoke.ts [base] [out] [players] [map]
const DESKTOP = { width: 1280, height: 800 };
const ROOM_CREATION_MS = 15_000;
const PEER_SYNC_MS = 20_000;
const EXPANSION_MS = 90_000;
const SETTLE_MS = 1500;

const coverageUrl = process.env.FUSE_GAME_COVERAGE_DIR
  ? process.env.ONLINE_URL
  : undefined;
if (process.env.FUSE_GAME_COVERAGE_DIR)
  assert.match(coverageUrl ?? "", /^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/);
const base =
  coverageUrl?.slice(0, -1) ?? process.argv[2] ?? "http://localhost:8787";
const out = coverageUrl
  ? "artifacts/fuse-craft-versus"
  : (process.argv[3] ?? "/tmp/fuse-craft-versus");
const players = Number(process.argv[4] ?? "2");
const mapId =
  process.argv[5] ?? (players > 2 ? "cortex-crossing" : "close-quarters");
const names = ["Host", "Friend", "Third", "Fourth", "Fifth", "Sixth"].slice(
  0,
  players,
);
const browser = await chromium.launch(
  coverageUrl ? { channel: "chrome", headless: true } : undefined,
);
const collectors: (() => Promise<void>)[] = [];
const errors: string[] = [];
const open = async (name: string) => {
  const context = await browser.newContext({
    viewport: DESKTOP,
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(`${name}: ${error.message}`));
  collectors.push(await startGameCoverage(page, { gameId: "fuse-craft" }));
  return page;
};
const join = async (page: Page, name: string) => {
  // The name is asked by the seat's dialog: an open seat's Join opens it.
  await page.locator('[data-action="take-slot"]').first().click();
  await page.locator("#player-name").fill(name);
  await page.locator('[data-action="join-seat"]').click();
};
async function createRoom() {
  const host = await open("host");
  await host.goto(`${base}/fuse-craft/?mute`);
  await host.getByRole("button", { name: "Play", exact: true }).click();
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.locator(".fui-room-code").waitFor({ timeout: ROOM_CREATION_MS });
  const code = (await host.locator(".fui-room-code").innerText()).trim();
  assert.match(host.url(), new RegExp(`room=${code}`));
  await join(host, "Host");
  await host
    .getByRole("button", { name: "Room settings", exact: true })
    .click();
  await host.locator("#room-map").selectOption(mapId);
  await host.keyboard.press("Escape");
  const guests: Page[] = [];
  for (const name of names.slice(1)) {
    const page = await open(name.toLowerCase());
    await page.goto(`${base}/fuse-craft/?mute&room=${code}`);
    await join(page, name);
    guests.push(page);
  }
  return { host, guests, code };
}
async function checkLobby(host: Page, guests: Page[]) {
  const everyone = [host, ...guests];
  for (const page of everyone) {
    for (const name of names)
      await page
        .locator(".room-seat", { hasText: name })
        .waitFor({ timeout: PEER_SYNC_MS });
    assert.equal(await page.locator("#room-map").inputValue(), mapId);
  }
  for (const page of guests)
    assert.equal(
      await page.locator('[data-action="start-room"]').count(),
      0,
      "only the host starts the match",
    );
  return everyone;
}
async function growTogether(host: Page, everyone: Page[]) {
  await host.screenshot({ path: `${out}-lobby.png` });
  await host.locator('[data-action="start-room"]').click();
  for (const page of everyone)
    await page
      .locator(".structure-brain")
      .nth(players - 1)
      .waitFor({ timeout: PEER_SYNC_MS });
  for (const page of everyone)
    await page.locator('[data-action="auto-expand"]').click();
  // Every view converges on the same networks.
  await host.waitForFunction(
    (count) => document.querySelectorAll(".structure-neuron").length >= count,
    players * 2,
    { timeout: EXPANSION_MS },
  );
  const cells = (page: Page) =>
    page
      .locator(".structure")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("data-cell")).sort(),
      );
  await host.waitForTimeout(SETTLE_MS);
  const views = await Promise.all(everyone.map(cells));
  for (const [i, view] of views.entries()) {
    const shared = views[0]!.filter((cell) => view.includes(cell));
    assert.ok(
      shared.length >= Math.min(views[0]!.length, view.length) - 2 * players,
      `${names[i]} agrees on the networks: ${views[0]} vs ${view}`,
    );
  }
  for (const [i, page] of everyone.entries())
    await page.screenshot({
      path: `${out}-${names[i]!.toLowerCase()}.png`,
    });
}
try {
  const { host, guests, code } = await createRoom();
  const everyone = await checkLobby(host, guests);
  await growTogether(host, everyone);
  // The host returns everyone to the lobby.
  await openTopMenu(host);
  await host
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await checkLobby(host, guests);
  assert.deepEqual(errors, []);
  for (const finish of collectors) await finish();
  console.log(
    `versus room ${code} (${players} players, ${mapId}): lobby, start, synced growth and return to lobby passed`,
  );
} finally {
  await browser.close();
}
