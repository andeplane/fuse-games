/** The real timing UI with synthetic media only. No mic input, clipboard access or live audio is needed. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { Page } from "playwright";
import { launchBrowser, newSmokePage } from "../../../scripts/lib/browser.js";
import { startGameCoverage } from "../../../scripts/lib/game-browser-coverage.js";
import { PREFS_KEY } from "../src/app/prefs.js";

interface Probe {
  copied: string;
  tracks: MediaStreamTrack[];
  context?: AudioContext;
}

const panel = (page: Page) => page.locator(".fm-dt");
const button = (page: Page, name: string) =>
  panel(page).getByRole("button", { name, exact: true });

async function syntheticDevices(page: Page) {
  await page.addInitScript(() => {
    const probe: Probe = { copied: "", tracks: [] };
    Object.assign(window, { timingProbe: probe });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text: string) {
          probe.copied = text;
        },
      },
    });
    let deny = true;
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        async getUserMedia() {
          if (deny) {
            deny = false;
            throw new DOMException("Synthetic denial", "NotAllowedError");
          }
          const context = (probe.context ??= new AudioContext());
          const stream = context.createMediaStreamDestination().stream;
          probe.tracks.push(...stream.getTracks());
          return stream;
        },
        async enumerateDevices() {
          return [
            {
              kind: "audioinput",
              deviceId: "silent",
              label: "Silent input",
              groupId: "",
            },
          ];
        },
      },
    });
  });
}

async function changeOffsets(page: Page) {
  const input = panel(page)
    .locator(".fm-dt-offset")
    .filter({ hasText: "INPUT" });
  const offset = () =>
    page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).offsetMs,
      PREFS_KEY,
    );
  await input.getByRole("button", { name: "+5", exact: true }).click();
  assert.equal(await offset(), 5);
  await input.getByRole("button", { name: "0", exact: true }).click();
  assert.equal(await offset(), 0);
}

async function checkCapture(page: Page) {
  const listen = button(page, "LISTEN WITH THE MICROPHONE");
  const stop = button(page, "STOP THE MICROPHONE");
  const stream = panel(page).locator(".fm-dt-scope");
  await listen.click();
  await panel(page)
    .getByText(/microphone was not allowed/i)
    .waitFor();
  await listen.click();
  await stream.waitFor();
  await stop.click();
  await stream.waitFor({ state: "hidden" });
  await listen.click();
  await stream.waitFor();
  return stop;
}

async function cancelRun(page: Page) {
  await page.locator(".fm-ts-rate").filter({ hasText: "3 / s" }).click();
  await page.locator(".fm-ts-eye").click();
  await page.locator('.fm-ts[data-phase="run"]').waitFor();
  assert.equal(await page.evaluate("window.fusemania.timingState().bpm"), 180);
  await page.locator(".fm-ts-stop").click();
  await page.locator('.fm-ts[data-phase="idle"]').waitFor();
}

async function checkTapLog(page: Page) {
  await page.locator(".fm-ts-ear").click();
  await page.waitForFunction("window.fusemania.timingState().heardMs >= 0");
  await page.keyboard.press("ArrowDown");
  await page.getByLabel("The lane: tap here", { exact: false }).click();
  await page.waitForFunction("window.fusemania.timing().totalPresses >= 2");
  await page.locator('.fm-ts[data-phase="result"]').waitFor();
  assert.equal(
    await page.evaluate("window.fusemania.timingState().advice.verdict"),
    "few",
  );
  await button(page, "RESET").click();
  assert.equal(
    await page.evaluate("window.fusemania.timing().totalPresses"),
    0,
  );
}

interface Entry {
  kind: string;
  on?: boolean;
  by?: string;
}

async function checkExport(page: Page) {
  await button(page, "COPY").click();
  const copy = await page.evaluate<string>("window.timingProbe.copied");
  assert.match(copy, /^Fusemania timing/);
  assert.match(copy, /offsets: audio/);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button(page, "SAVE LOG").click(),
  ]);
  assert.match(download.suggestedFilename(), /^fusemania-timing-.*\.jsonl$/);
  const rows = await readFile(await download.path(), "utf8");
  const log = rows
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Entry);
  assert.equal(log[0]?.kind, "session");
  assert.deepEqual(
    log.filter((row) => row.kind === "mic").map((row) => row.on),
    [false, true, false, true, false],
  );
  assert.deepEqual(
    log.filter((row) => row.kind === "run").map((row) => row.by),
    ["eye", "ear"],
  );
  assert.ok(log.some((row) => row.kind === "result" && row.by === "ear"));
}

async function exerciseTiming(page: Page) {
  await syntheticDevices(page);
  const base = process.env.ONLINE_URL ?? "http://localhost:8787/";
  await page.goto(
    new URL("fusemania/?timing&seconds=2&rate=120&debugtiming", base).href,
  );
  await page.locator(".fm-ts").waitFor();
  await changeOffsets(page);
  await cancelRun(page);
  const stop = await checkCapture(page);
  await checkTapLog(page);
  await stop.click();
  await panel(page).locator(".fm-dt-scope").waitFor({ state: "hidden" });
  const tracks = await page.evaluate<string[]>(
    "window.timingProbe.tracks.map(track=>track.readyState)",
  );
  assert.deepEqual(tracks, ["ended", "ended"]);
  await page.evaluate("window.timingProbe.context.close()");
  await checkExport(page);
}

const browser = await launchBrowser("chrome", {
  headless: true,
  args: ["--mute-audio", "--use-fake-device-for-media-stream"],
});
try {
  const page = await newSmokePage(
    browser,
    { viewport: { width: 1440, height: 900 } },
    30000,
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const finish = await startGameCoverage(page, { gameId: "fusemania" });
  await exerciseTiming(page);
  assert.deepEqual(errors, []);
  await finish();
  console.log(
    "Timing offsets, cancellation, synthetic input release and exported run history passed.",
  );
} finally {
  await browser.close();
}
