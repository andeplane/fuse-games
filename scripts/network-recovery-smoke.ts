import type { Page } from "playwright";
import { joinProbeRoom } from "./lib/riders/probe-room.js";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { launchSelected } from "./lib/browser.js";
import { readyRoom } from "./lib/ready-room.js";
import { instrument } from "./p2p-measure.js";

interface Pose {
  x: number;
  y: number;
  angle: number;
}
interface Render {
  epochAt: number;
  phase: string;
  players: Array<{ id: string; alive: boolean; canonical: Pose; shown: Pose }>;
}
interface Trace {
  snapshots: Array<{
    phase: string;
    playerId: string;
    players: Array<{
      id: string;
      alive: boolean;
      heldMotion?: { left: boolean; right: boolean };
    }>;
    metrics: { rollbacks: number; mismatches: number };
  }>;
  renders: Render[];
  dropFastUntil: number;
}

const MAX_SAMPLE_GAP_MS = 50;
const MIN_FRAMES = 10;
const CORRECTION_DEGREES = 30;
const RELEASE_DELAY_MS = 500;
const STALL_MS = 100;
const SETTLE_MS = 250;

const browser = await launchSelected("chromium", { headless: true });
const errors: string[] = [];
const pages = await Promise.all(
  [0, 1].map(async () => {
    const page = await (
      await browser.newContext({ viewport: { width: 1100, height: 760 } })
    ).newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.setDefaultTimeout(20_000);
    await instrument(page, false);
    return page;
  }),
);
const [host, guest] = pages as [Page, Page];
assert.ok(host && guest);
async function startRound() {
  await host.addInitScript(() =>
    localStorage.setItem("fuse-riders-player-name", "Anchor"),
  );
  await guest.addInitScript(() =>
    localStorage.setItem("fuse-riders-player-name", "Pilot"),
  );
  await joinProbeRoom(
    host,
    guest,
    process.env.ONLINE_URL ?? "http://localhost:8787/",
  );
  await readyRoom(host);
  for (const page of pages) {
    await page.waitForFunction(
      () =>
        (Reflect.get(window, "__trace") as Trace).snapshots.at(-1)?.phase ===
        "playing",
    );
    await page.locator('.online-arena[data-renderer-status="ready"]').waitFor();
  }
  const peerId = await guest.evaluate(
    () => (Reflect.get(window, "__trace") as Trace).snapshots.at(-1)!.playerId,
  );
  return peerId;
}
async function delaySteeringRelease(peerId: string) {
  await guest.keyboard.down("ArrowLeft");
  await host.waitForFunction(
    (id) =>
      (Reflect.get(window, "__trace") as Trace).snapshots
        .at(-1)
        ?.players.find((p) => p.id === id)?.heldMotion?.left === true,
    peerId,
  );
  await guest.waitForTimeout(100);
  const start = await host.evaluate(
    () => performance.timeOrigin + performance.now(),
  );
  await guest.evaluate((delay) => {
    (Reflect.get(window, "__trace") as Trace).dropFastUntil =
      performance.timeOrigin + performance.now() + delay;
  }, RELEASE_DELAY_MS);
  await guest.keyboard.up("ArrowLeft");
  await host.waitForFunction((id) => {
    const latest = (Reflect.get(window, "__trace") as Trace).snapshots.at(-1);
    return (
      latest &&
      latest.metrics.rollbacks > 0 &&
      latest.players.find((p) => p.id === id)?.heldMotion?.left === false
    );
  }, peerId);
  await host.waitForTimeout(SETTLE_MS);
  return start;
}

async function stallDuringRelease(peerId: string) {
  // A short foreground main-thread stall is application impairment, not IP packet loss.
  await guest.keyboard.down("ArrowRight");
  await host.waitForFunction(
    (id) =>
      (Reflect.get(window, "__trace") as Trace).snapshots
        .at(-1)
        ?.players.find((p) => p.id === id)?.heldMotion?.right === true,
    peerId,
  );
  await Promise.all([
    host.evaluate((duration) => {
      const end = performance.now() + duration;
      while (performance.now() < end) {
        /* deliberate 100 ms browser workload */
      }
    }, STALL_MS),
    guest.keyboard.up("ArrowRight"),
  ]);
  await host.waitForFunction((id) => {
    const motion = (Reflect.get(window, "__trace") as Trace).snapshots
      .at(-1)
      ?.players.find((p) => p.id === id)?.heldMotion;
    return motion && !motion.left && !motion.right;
  }, peerId);
  await host.waitForTimeout(SETTLE_MS);
}

function measureRecovery(trace: Trace, start: number, peerId: string) {
  const renders = trace.renders.filter(
    (render) => render.epochAt >= start && render.phase === "playing",
  );
  assert.ok(
    renders.every((render) =>
      render.players.every(
        (player) => Object.keys(player.shown).sort().join(",") === "angle,x,y",
      ),
    ),
    "render diagnostics contain compact poses, never whole riders or trail history",
  );
  let rawDegrees = 0,
    shownDegrees = 0,
    sampled = 0;
  const angleDegrees = (difference: number) =>
    (Math.abs(Math.atan2(Math.sin(difference), Math.cos(difference))) * 180) /
    Math.PI;
  for (let i = 1; i < renders.length; i++) {
    const prior = renders[i - 1]!,
      current = renders[i]!;
    if (current.epochAt - prior.epochAt > MAX_SAMPLE_GAP_MS) continue;
    const a = prior.players.find((p) => p.id === peerId),
      b = current.players.find((p) => p.id === peerId);
    if (!a?.alive || !b?.alive) continue;
    sampled++;
    rawDegrees = Math.max(
      rawDegrees,
      angleDegrees(a.canonical.angle - b.canonical.angle),
    );
    shownDegrees = Math.max(
      shownDegrees,
      angleDegrees(a.shown.angle - b.shown.angle),
    );
  }
  assert.ok(sampled > MIN_FRAMES, "real rendered frames recorded");
  assert.ok(
    rawDegrees > CORRECTION_DEGREES,
    `blackout exercised a correction: ${rawDegrees}`,
  );
  assert.ok(
    shownDegrees < CORRECTION_DEGREES && shownDegrees < rawDegrees,
    `portrait correction was bounded: raw ${rawDegrees}, shown ${shownDegrees}`,
  );
  assert.equal(trace.snapshots.at(-1)!.metrics.mismatches, 0);
  return { sampled, rawDegrees, shownDegrees };
}

try {
  const peerId = await startRound();
  const start = await delaySteeringRelease(peerId);
  await stallDuringRelease(peerId);
  const trace = await host.evaluate(
    () => Reflect.get(window, "__trace") as Trace,
  );
  const { sampled, rawDegrees, shownDegrees } = measureRecovery(
    trace,
    start,
    peerId,
  );
  assert.deepEqual(errors, []);
  const name = process.env.BROWSER === "webkit" ? "webkit" : "chromium";
  await mkdir("artifacts", { recursive: true });
  await host.screenshot({ path: `artifacts/network-recovery-${name}.png` });
  const report = {
    revision: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    browser: name,
    scenario:
      "two browser contexts, 500 ms sender-side input-channel blackout on steering release",
    foregroundStallMs: STALL_MS,
    sampled,
    rawDegrees,
    shownDegrees,
    mismatches: trace.snapshots.at(-1)!.metrics.mismatches,
    errors,
  };
  await writeFile(
    `artifacts/network-recovery-${name}.json`,
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
