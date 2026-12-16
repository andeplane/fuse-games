import type { Page } from "playwright";
import { browserKind, launchBrowser } from "./lib/browser.js";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { defaultRoomSettings } from "../games/fuse-riders/src/engine/room-settings.js";
import { smokeTimeout } from "./smoke-timeout.js";
import {
  assertRecapLayout,
  checkDesktopReplay,
  reopenResults,
} from "./lib/recap-layout.js";
/**
 * End-of-match recap evidence: a solo match plays to completion, the report opens only after the
 * final-round pause, shows standings and highlights with expandable statistics, closes, and reopens from RESULTS on a desktop
 * viewport and on a phone-landscape viewport. BROWSER=webkit selects WebKit; HOME_URL the served app.
 */
const base = process.env.HOME_URL ?? "http://127.0.0.1:4188/";
// Reports and screenshots have always called the bundled Chromium "chrome".
const kind = browserKind("chromium");
const browserName = kind === "webkit" ? "webkit" : "chrome";
interface RecapSnapshot {
  phase: string;
  tick: number;
  pauseEndsAt: number | undefined;
  dialogOpen: boolean;
  alive: boolean | undefined;
  /** The arena announcer as it stood when the snapshot arrived: `round` or `final`, its label and its headline. */
  banner: { kind: string; small: string; big: string } | undefined;
}
interface ViewportResult {
  viewport: { width: number; height: number };
  matchOverTick: number;
  pauseTicks: number;
  champions: number;
  awards: number;
  totals: number;
  rows: number;
  comparisonScrolls: boolean;
  screenshots: string[];
}
const results: object[] = [];
await mkdir("artifacts", { recursive: true });
const identity = {
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim(),
  date: new Date().toISOString(),
  base,
  browser: browserName,
};
const oneRound = {
  ...defaultRoomSettings(),
  match: "rounds" as const,
  length: 1,
};

const browser = await launchBrowser(kind, { headless: true });
type Viewport = ViewportResult["viewport"];
async function recordSnapshots(
  page: Page,
  phone: boolean,
  snapshots: RecapSnapshot[],
) {
  await page.exposeFunction(
    "recordRecapSnapshot",
    (snapshot: RecapSnapshot) => {
      snapshots.push(snapshot);
    },
  );
  // The dialog state is read inside the page at the moment each authoritative snapshot is published, so the pause is observed exactly.
  await page.addInitScript(
    (settings: string | undefined) => {
      if (settings)
        localStorage.setItem("fuse-riders-room-settings-v2", settings);
      window.addEventListener("fuse-benchmark", (event) => {
        const detail = (
          event as CustomEvent<{
            kind: string;
            phase: string;
            tick: number;
            phaseEndsAtTick?: number;
            players: Array<{ id: string; alive: boolean }>;
          }>
        ).detail;
        if (detail.kind !== "snapshot") return;
        void Reflect.get(
          window,
          "recordRecapSnapshot",
        )({
          phase: detail.phase,
          tick: detail.tick,
          pauseEndsAt: detail.phaseEndsAtTick,
          dialogOpen: Boolean(
            document.querySelector(
              "dialog.game-dialog[open]:not(.stats-dialog)",
            ),
          ),
          alive: detail.players.find((player) => player.id === "solo")?.alive,
          banner: (() => {
            if (detail.phase !== "matchOver") return undefined;
            const card = document.querySelector<HTMLElement>(
              ".online-announce:not([hidden])",
            );
            if (!card || getComputedStyle(card).display === "none")
              return undefined;
            return {
              kind:
                ["final", "round"].find((kind) =>
                  card.classList.contains(kind),
                ) ?? "other",
              small: card.querySelector(".announce-small")?.textContent ?? "",
              big: card.querySelector("strong")?.textContent ?? "",
            };
          })(),
        });
      });
    },
    phone ? JSON.stringify(oneRound) : undefined,
  );
}

function checkBanners(snapshots: RecapSnapshot[], pauseEnd: number) {
  // Records arrive in order, so every pause-time record is in by now.
  const paused = snapshots.filter(
    (snapshot) => snapshot.phase === "matchOver" && snapshot.tick < pauseEnd,
  );
  assert.ok(
    paused.length > 0 && paused.every((snapshot) => !snapshot.dialogOpen),
    "the report must stay closed during the final-round pause",
  );
  // The pause is two beats on every screen: the final round's own result, then the match winner. One card naming the
  // match winner for the whole pause read as the winner of the round. The card trails its snapshot by one record.
  // A round that ends in overtime leaves its overtime card in the first record: not one of the two beats.
  const banners = paused.flatMap((snapshot) =>
      snapshot.banner && snapshot.banner.kind !== "other"
        ? [snapshot.banner]
        : [],
    ),
    firstFinal = banners.findIndex((banner) => banner.kind === "final");
  // Portrait devices now render the rotated arena, so every orientation must show both beats.
  assert.ok(
    firstFinal > 0,
    `the round result comes before the match result: ${JSON.stringify(banners.map((banner) => banner.kind))}`,
  );
  for (const [index, banner] of banners.entries())
    if (index < firstFinal) {
      assert.equal(banner.kind, "round", JSON.stringify(banner));
      assert.match(banner.small, /^FINAL ROUND/);
      assert.match(banner.big, /THE ROUND$|^DRAW$/);
    } else {
      assert.equal(banner.kind, "final", JSON.stringify(banner));
      assert.match(banner.small, /^MATCH (WINNER|RESULT)$/);
      assert.match(banner.big, /THE MATCH$|^SHARED VICTORY$/);
    }
}

async function checkRecap(viewport: Viewport) {
  const phone = viewport.width < 1000;
  const context = await browser.newContext({
    viewport,
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(smokeTimeout(20000));
  const errors: string[] = [],
    snapshots: RecapSnapshot[] = [];
  page.on("pageerror", (error) => errors.push(error.stack ?? error.message));
  await recordSnapshots(page, phone, snapshots);
  const tag = `${browserName}-${viewport.width}x${viewport.height}`;
  const latest = () => snapshots.at(-1);
  const waitFor = async (
    predicate: () => boolean,
    timeoutMs: number,
    what: string,
  ) => {
    const deadline = Date.now() + timeoutMs;
    while (!predicate()) {
      assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
      await page.waitForTimeout(50);
    }
  };
  async function playRound() {
    await page.goto(new URL("?solo=1&benchmark=1&mute", base).href);
    await page.waitForFunction(() =>
      document.querySelector("canvas")?.dataset.renderer?.startsWith("phaser-"),
    );
    await waitFor(() => snapshots.length > 0, 20000, "first snapshot");
    assert.equal(
      await page
        .getByRole("button", {
          name: "RESULTS",
          exact: true,
          includeHidden: true,
        })
        .evaluate((element: HTMLElement) => element.hidden),
      true,
      "RESULTS stays hidden before the match ends",
    );
    if (!phone) {
      // The desktop run picks the shortest format through the real settings menu; a new length applies to the next match.
      await page
        .getByRole("button", { name: "Match settings", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor({ state: "visible" });
      await dialog
        .getByRole("button", { name: "3 ROUNDS · QUICK", exact: true })
        .click();
      assert.equal(await page.getByLabel("Match length").inputValue(), "3");
      await page.getByLabel("Match length").fill("1"); // saves on input
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await dialog.waitFor({ state: "hidden" });
      await page
        .getByRole("button", { name: "BACK TO LOBBY", exact: true })
        .click();
      await page
        .getByRole("button", { name: "START RACE", exact: true })
        .click();
    }
    await waitFor(() => latest()?.phase === "playing", 20000, "round start");
    // Steer in a tight circle so the human rider leaves the round quickly; the AI riders finish it.
    await page.keyboard.down("ArrowLeft");
    const steerUntil = Date.now() + 12000;
    while (Date.now() < steerUntil && latest()?.alive !== false)
      await page.waitForTimeout(100);
    await page.keyboard.up("ArrowLeft");
    await waitFor(() => latest()?.phase === "matchOver", 130000, "match over");
  }

  async function checkPause() {
    const first = snapshots.find((snapshot) => snapshot.phase === "matchOver")!;
    // A final round with a highlight moment pauses longer for the replay (ADR 044), so the pause end is read, not assumed.
    const matchOverTick = first.tick,
      pauseEnd = first.pauseEndsAt ?? matchOverTick + 60;
    await page
      .locator(".match-recap-report")
      .waitFor({ state: "visible", timeout: smokeTimeout(20000) });
    // The snapshot published at the end of the pause is recorded before that same tick opens the dialog, so the first
    // record that saw it open is a later tick, still on its way through exposeFunction when the report is visible (#130).
    await waitFor(
      () =>
        snapshots.some(
          (snapshot) =>
            snapshot.phase === "matchOver" &&
            snapshot.tick >= pauseEnd &&
            snapshot.dialogOpen,
        ),
      smokeTimeout(5000),
      "the report opens after the pause",
    );
    checkBanners(snapshots, pauseEnd);
    return { matchOverTick, pauseEnd };
  }

  async function checkNavigation() {
    if (!phone) {
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "REMATCH", exact: true })
        .click();
      await waitFor(
        () => latest()?.phase === "countdown",
        20000,
        "rematch replays the match instead of returning to the lobby",
      );
      await page
        .getByRole("button", {
          name: "RESULTS",
          exact: true,
          includeHidden: true,
        })
        .waitFor({ state: "hidden" });
      assert.equal(
        await page.getByRole("dialog").isVisible(),
        false,
        "a rematch does not reopen the old report",
      );
      assert.equal(
        await page
          .locator(".online-app")
          .evaluate((element) =>
            element.classList.contains("scene-background"),
          ),
        false,
        "rematch restores the sharp playing arena",
      );
    }
    if (phone) {
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Back to lobby", exact: true })
        .click();
      await waitFor(
        () => latest()?.phase === "lobby",
        20000,
        "footer returns to lobby",
      );
      assert.ok(
        await page.locator(".online-arena").isVisible(),
        "the lobby retains the actual arena",
      );
      assert.ok(
        await page
          .locator(".online-arena")
          .evaluate((element) =>
            getComputedStyle(element).filter.includes("blur"),
          ),
        "lobby keeps the scene treatment",
      );
      assert.equal(await page.getByRole("dialog").isVisible(), false);
    }
  }

  try {
    await playRound();
    const { matchOverTick, pauseEnd } = await checkPause();
    const layout = await assertRecapLayout(page);
    if (!phone) await checkDesktopReplay(page, { viewport, tag, browserName });
    const screenshots = await reopenResults(page, tag, phone);
    await checkNavigation();
    assert.deepEqual(errors, []);
    const result: ViewportResult = {
      viewport,
      matchOverTick,
      pauseTicks: pauseEnd - matchOverTick,
      ...layout,
      screenshots,
    };
    results.push({ browser: browserName, passed: true, ...result });
    console.log(
      `PASS ${tag} match recap (${layout.champions} champions, ${layout.awards} awards, ${layout.rows} rows)`,
    );
  } catch (error) {
    await page
      .screenshot({ path: `artifacts/match-recap-failure-${tag}.png` })
      .catch(() => {});
    results.push({
      browser: browserName,
      viewport,
      passed: false,
      error: String(error),
      errors,
      lastSnapshots: snapshots.slice(-10),
    });
    throw error;
  } finally {
    await context.close();
    await writeFile(
      `artifacts/match-recap-smoke-${browserName}.json`,
      JSON.stringify({ identity, results }, null, 2),
    );
  }
}
try {
  for (const viewport of [
    { width: 1280, height: 800 },
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await checkRecap(viewport);
  }
} finally {
  await browser.close();
}
