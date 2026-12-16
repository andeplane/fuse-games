import type { Page } from "playwright";
import assert from "node:assert/strict";
import { launchSelected } from "./lib/browser.js";
import { startGameCoverage } from "./lib/game-browser-coverage.js";

type ProbeWindow = Window & {
  fusemania?: { clock(): { roomMs?: number } };
  pickerReads(): number;
  storeBest(song: string): void;
};

const base = process.env.ONLINE_URL ?? "http://127.0.0.1:5237/";

async function recordBestReads(page: Page) {
  await page.addInitScript(() => {
    const probe = window as unknown as ProbeWindow;
    const read = Storage.prototype.getItem;
    const keys = new Set<string>();
    let hiddenReads = 0;
    probe.pickerReads = () => hiddenReads;
    probe.storeBest = (song) => {
      const prefix = `fusemania-best-${song}-`;
      for (const key of keys) {
        if (key.startsWith(prefix)) localStorage.setItem(key, "988000");
      }
    };
    Storage.prototype.getItem = function (key: string) {
      if (key.startsWith("fusemania-best-")) {
        keys.add(key);
        if (
          document.querySelector(
            'main[data-screen="play"][data-stage="running"]',
          )
        )
          hiddenReads++;
      }
      return read.call(this, key);
    };
  });
}
async function checkHiddenPicker(page: Page) {
  await page.goto(new URL("fusemania/?solo=1&mute", base).href);
  await page
    .locator('main[data-screen="play"][data-stage="running"]')
    .waitFor();
  const waitForRoomTime = (ms: number) =>
    page.waitForFunction(
      (target) =>
        ((window as unknown as ProbeWindow).fusemania?.clock().roomMs ?? 0) >=
        target,
      ms,
    );
  const reads = () =>
    page.evaluate(() => (window as unknown as ProbeWindow).pickerReads());
  await waitForRoomTime(1_000);
  const before = await reads();
  await waitForRoomTime(3_000);
  const hiddenReads = (await reads()) - before;
  assert.equal(
    hiddenReads,
    0,
    "the hidden song picker skips personal-best lookups",
  );
  return hiddenReads;
}
async function checkSelectedBest(page: Page) {
  const main = page.locator("main[data-screen]");
  const song = await main.getAttribute("data-song");
  assert.ok(song);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "SONG SELECT", exact: true }).click();
  const selectedBest = page.locator(
    'main[data-screen="lobby"] .fm-picker-chip[aria-pressed="true"] .fm-picker-chip-best',
  );
  await selectedBest.waitFor({ state: "attached" });
  await page.evaluate(
    (id) => (window as unknown as ProbeWindow).storeBest(id),
    song,
  );
  await selectedBest.filter({ hasText: "98.80%" }).waitFor();
  assert.equal(await main.getAttribute("data-song"), song);
}

const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId: "fusemania" });
  await recordBestReads(page);
  const hiddenReads = await checkHiddenPicker(page);
  await checkSelectedBest(page);
  assert.deepEqual(errors, []);
  await finish();
  console.log(JSON.stringify({ hiddenReads, personalBestRefreshed: true }));
} finally {
  await browser.close();
}
