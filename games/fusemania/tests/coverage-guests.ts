/** Two independent browsers in one song room. No service or game state is injected. */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import {
  openPlayOptions,
  takeHostSeat,
} from "../../../scripts/lib/main-menu.js";

const base = new URL(
  "fusemania/?mute",
  process.env.ONLINE_URL ?? "http://localhost:8787/",
);
const lobby = 'main[data-screen="lobby"]';
const playing = 'main[data-screen="play"][data-stage="running"]';
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function takeSeat(page: Page, name: string) {
  await takeHostSeat(page, name);
  await page
    .locator(".fui-roster-name", { hasText: name + " (you)" })
    .waitFor();
}

async function hostRoom(host: Page) {
  await host.goto(base.href);
  await host.locator('.fui-main-menu[data-attract-state="running"]').waitFor();
  await openPlayOptions(host);
  await button(host, "Host room").click();
  await takeSeat(host, "Ada");
  const code = new URL(host.url()).searchParams.get("room");
  assert.ok(code);
  const slot = host
    .locator(".fui-room-open-slot:not(.fui-slot-occupied)")
    .first();
  const seat = await slot.getAttribute("data-slot");
  assert.ok(seat);
  await slot.locator(".fui-slot-join").click();
  await host
    .locator(`.fui-slot-occupied[data-slot="${seat}"] .fui-roster-name`, {
      hasText: "Ada",
    })
    .waitFor();
  await slot.locator(".fui-slot-ai").click();
  await host.locator(".fm-remove:visible").click();
  await host.locator(".fm-remove").waitFor({ state: "detached" });
  assert.equal(await host.locator(".fui-roster-name").count(), 1);
  return code;
}

async function joinRoom(guest: Page, code: string) {
  const url = new URL(base);
  url.searchParams.set("room", code);
  await guest.goto(url.href);
  await guest.locator(lobby).waitFor();
  await takeSeat(guest, "Bea");
  await guest.locator(".fui-roster-name", { hasText: "Ada" }).waitFor();
  assert.equal(await button(guest, "RANDOM SONG").count(), 0);
}

async function checkHostSettings(host: Page, guest: Page) {
  const shared = host.locator(".fm-tv-option input");
  await shared.check();
  await button(host, "OPEN TV SCREEN").waitFor();
  assert.equal(await guest.locator(".fm-tv-option:visible").count(), 0);
  await shared.uncheck();
  await button(host, "OPEN TV SCREEN").waitFor({ state: "hidden" });
  for (const mode of ["battle", "score"]) {
    const choice = `.fm-picker-mode[data-mode="${mode}"]`;
    await host.locator(choice).click();
    const follower = guest.locator(choice + '[aria-pressed="true"]');
    await follower.waitFor({ state: "attached" });
    assert.ok(await follower.isDisabled());
  }
}

async function chooseSong(host: Page, guest: Page) {
  const initial = await host.locator(lobby).getAttribute("data-song");
  assert.ok(initial);
  await button(host, "RANDOM SONG").click();
  await host.waitForFunction((previous) => {
    const song =
      document.querySelector<HTMLElement>("main.fm-room")?.dataset.song;
    return !!song && song !== previous;
  }, initial);
  const selected = await host.locator(lobby).getAttribute("data-song");
  assert.ok(selected);
  await guest.waitForFunction(
    (song) =>
      document.querySelector<HTMLElement>("main.fm-room")?.dataset.song ===
      song,
    selected,
  );
  return selected;
}

async function shareSong(host: Page, song: string) {
  // Keep the worker clipboard private. Capture only the link supplied by this button.
  await host.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text: string) {
          document.body.dataset.copiedSong = text;
        },
      },
    });
  });
  await button(host, "Copy a link to this song").click();
  await host.locator("body[data-copied-song]").waitFor();
  const link = new URL(
    (await host.locator("body").getAttribute("data-copied-song"))!,
  );
  assert.equal(link.pathname, base.pathname);
  assert.deepEqual([...link.searchParams.keys()].sort(), ["chart", "song"]);
  assert.equal(link.searchParams.get("song"), song);
  assert.match(link.searchParams.get("chart")!, /^\d+$/);
}

async function readyUp(host: Page, guest: Page) {
  await button(guest, "READY").click();
  await button(guest, "READY ✓").waitFor();
  await host
    .locator(".fui-slot-occupied", { hasText: "Bea" })
    .getByText(/READY ·/)
    .waitFor();
  await button(guest, "READY ✓").click();
  await button(guest, "READY").waitFor();
  await host.locator(".fm-start:disabled").waitFor();
  await button(guest, "READY").click();
  await button(guest, "READY ✓").waitFor();
  await host.locator(".fm-start:enabled").click();
}

type GameWindow = Window & {
  fusemania: {
    clock(): { roomMs?: number };
    notes(): unknown[];
    latency(): { keys: number };
    latencyText(): string;
  };
};

async function checkGuestInput(guest: Page) {
  await guest.waitForFunction(() =>
    Number.isFinite((window as unknown as GameWindow).fusemania.clock().roomMs),
  );
  const before = await guest.evaluate(
    () => (window as unknown as GameWindow).fusemania.latency().keys,
  );
  await guest.keyboard.press("ArrowLeft");
  const result = await guest.evaluate(() => {
    const game = (window as unknown as GameWindow).fusemania;
    return {
      notes: game.notes().length,
      keys: game.latency().keys,
      report: game.latencyText(),
    };
  });
  assert.ok(result.notes > 0);
  assert.equal(result.keys, before + 1);
  assert.ok(result.report.includes(`presses: ${result.keys} key`));
}

async function playTogether(host: Page, guest: Page, song: string) {
  for (const page of [host, guest]) {
    await page.locator(playing).waitFor();
    assert.equal(await page.locator(playing).getAttribute("data-song"), song);
  }
  await checkGuestInput(guest);
  await guest.keyboard.press("Escape");
  await button(guest, "RESUME").waitFor();
  assert.equal(await button(guest, "RESTART FOR EVERYONE").count(), 0);
  assert.equal(await button(guest, "SONG SELECT FOR EVERYONE").count(), 0);
  await button(guest, "RESUME").click();
  await button(guest, "RESUME").waitFor({ state: "hidden" });
  assert.ok(await host.locator(playing).isVisible());
  await host.keyboard.press("Escape");
  await button(host, "SONG SELECT FOR EVERYONE").click();
  for (const page of [host, guest]) await page.locator(lobby).waitFor();
  await guest.locator(".fui-roster-name", { hasText: "Bea (you)" }).waitFor();
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const viewport = { width: 1440, height: 900 };
  const host = await newSmokePage(browser, { viewport }, 30000);
  const guest = await newSmokePage(browser, { viewport }, 30000);
  const errors: string[] = [];
  const finishes = [];
  for (const page of [host, guest]) {
    page.on("pageerror", (error) => errors.push(error.message));
    finishes.push(await startGameCoverage(page, { gameId: "fusemania" }));
  }
  const code = await hostRoom(host);
  await joinRoom(guest, code);
  await checkHostSettings(host, guest);
  const song = await chooseSong(host, guest);
  await shareSong(host, song);
  await readyUp(host, guest);
  await playTogether(host, guest, song);
  assert.deepEqual(errors, []);
  for (const finish of finishes) await finish();
  console.log(
    "Both players saw the same song, seat changes and return to the lobby.",
  );
} finally {
  await browser.close();
}
