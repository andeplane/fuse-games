/** Party shares the song and chart, but input calibration stays on the player's device. */
import assert from "node:assert/strict";
import { defaultPick } from "fuse-network-protocol";
import type { Page } from "playwright";
import type { TimingScreen } from "./src/app/timing-screen.js";
import { launchSelected, newSmokePage } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import {
  configureParty,
  enterParty,
  hostParty,
} from "../../scripts/lib/party-lobby.js";

const base = new URL(
  "party/",
  process.env.ONLINE_URL ?? "http://localhost:8787/",
);
const browser = await launchSelected("chrome");
const errors: string[] = [];

type TimingWindow = typeof window & {
  fusemania: {
    timing: TimingScreen["snapshot"];
    timingState: TimingScreen["state"];
  };
};

async function calibrate(page: Page, source: "key" | "touch") {
  const finish = await startGameCoverage(page, { gameId: "fusemania" });
  await page.goto(
    new URL("../fusemania/?timing&debugtiming&seconds=2&mute", base).href,
  );
  const input = page.locator(".fm-dt-offset", { hasText: "INPUT" });
  await page.locator(".fm-dt-click", { hasText: /^2 \/ s$/ }).click();
  await page.locator(".fm-ts-eye").click();
  await page.waitForFunction(() => {
    const state = (window as TimingWindow).fusemania.timingState();
    return state.bpm === 120 && state.heardMs !== undefined;
  });
  if (source === "touch") {
    await page.locator(".fm-ts-lane").tap();
    // Stopping calibration must leave the guest on this page with their own settings.
    await page.keyboard.press("Escape");
    await page.locator('.fm-ts[data-phase="idle"]').waitFor();
  } else {
    await page.keyboard.press("ArrowLeft");
    await page.locator('.fm-ts[data-phase="result"]').waitFor();
  }
  assert.equal(
    await page.evaluate(
      () => (window as TimingWindow).fusemania.timing().presses.at(-1)?.source,
    ),
    source,
  );
  await input.getByRole("button", { name: "+5", exact: true }).click();
  await input.locator("output", { hasText: /\+5/ }).waitFor();
  if (source === "touch") {
    await input.getByRole("button", { name: "0", exact: true }).click();
    await input.locator("output", { hasText: /^0 ms$/ }).waitFor();
  }
  await finish();
}

async function playing(page: Page) {
  const result = await page.waitForFunction(() => {
    const frame = document.querySelector<HTMLIFrameElement>(
      'body[data-playing="true"] iframe[data-party-game="fusemania"]',
    );
    if (!frame || frame.inert) return;
    const game = (
      frame.contentWindow as
        | (Window & {
            fusemania?: {
              notes(): number[][];
              latency(): { offsetMs: number };
              clock(): { roomMs: number };
            };
          })
        | null
    )?.fusemania;
    if (!game || !(game.clock().roomMs > 0)) return;
    const notes = game.notes();
    if (notes.length) return { notes, offset: game.latency().offsetMs };
  });
  const state = await result.jsonValue();
  assert.ok(state);
  return state;
}

try {
  const host = await newSmokePage(browser, {}, 45_000);
  const guest = await newSmokePage(browser, { hasTouch: true }, 45_000);
  for (const page of [host, guest])
    page.on("pageerror", (error) => errors.push(error.message));
  await calibrate(host, "key");
  await calibrate(guest, "touch");
  const { endpoint, code } = await hostParty(host, base, "Ada");
  await enterParty(guest, base, "Bo", code);
  await configureParty(host, endpoint, code, {
    shared: false,
    homePicks: false,
    trailingPicks: false,
    picks: [defaultPick("fusemania", 2), defaultPick("fuse-surge", 2)],
  });
  await guest.locator('.party-tile[data-game="fusemania"]').waitFor();
  await guest.getByRole("button", { name: /^Ready$/i }).click();
  const finish = await startGameCoverage(host, { gameId: "fusemania" });
  await host.getByRole("button", { name: /^Start Cup$/i }).click();
  const [ada, bo] = await Promise.all([playing(host), playing(guest)]);
  assert.deepEqual(ada.notes, bo.notes);
  assert.equal(ada.offset, 5);
  assert.equal(bo.offset, 0);
  assert.deepEqual(errors, []);
  console.log(
    "Fusemania Cup started with the same chart and per-device input offsets",
  );
  await finish();
} finally {
  await browser.close();
}
