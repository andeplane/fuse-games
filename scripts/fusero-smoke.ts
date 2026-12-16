import assert from "node:assert/strict";
import type { Page } from "playwright";
import { launchSelected } from "./lib/browser.js";
import { startRoomService } from "./lib/server.js";
import { startGameCoverage } from "./lib/game-browser-coverage.js";
import { checkSolo } from "./lib/fusero/solo.js";
import { checkRoom } from "./lib/fusero/room.js";

/** Native Classic behavior through real menus and controls; the app hook is read-only. */
const server = process.env.ONLINE_URL ? undefined : await startRoomService();
const base = process.env.ONLINE_URL ?? server!.url;
const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
const errors: string[] = [],
  audioRequests: string[] = [],
  reportRequests: string[] = [];
const coverage = new Map<Page, () => Promise<void>>();
let succeeded = false;
async function checkpointCoverage(page: Page): Promise<void> {
  const finish = coverage.get(page);
  if (!finish) return;
  await finish();
  coverage.set(page, await startGameCoverage(page, { gameId: "fusero" }));
}
const contexts = await Promise.all([
  browser.newContext({ viewport: { width: 1280, height: 720 } }),
  browser.newContext({
    viewport: { width: 393, height: 852 },
    hasTouch: true,
    isMobile: true,
  }),
  browser.newContext({ viewport: { width: 1440, height: 900 } }),
]);
try {
  const [host, peer, tv] = await Promise.all(
    contexts.map((context) => context.newPage()),
  );
  assert.ok(host && peer && tv);
  for (const page of [host, peer, tv]) {
    coverage.set(page, await startGameCoverage(page, { gameId: "fusero" }));
    page.setDefaultTimeout(20_000);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (new URL(request.url()).pathname.includes("/fusero/audio/"))
        audioRequests.push(request.url());
      if (new URL(request.url()).pathname === "/api/telemetry/reports")
        reportRequests.push(request.url());
    });
  }
  const preview = { base, checkpointCoverage };
  const keys = await checkSolo(host, preview);
  await checkRoom({ host, peer, tv }, preview, keys);
  assert.deepEqual(audioRequests, [], "muted previews never request samples");
  assert.deepEqual(
    reportRequests,
    [],
    "opening and closing a report never submits one",
  );
  assert.deepEqual(errors, [], "no browser runtime exceptions");
  succeeded = true;
  console.log(
    "Fusero Classic smoke passed (solo preparation, two players and a display)",
  );
} catch (error) {
  console.error(error);
  for (const [index, context] of contexts.entries())
    for (const page of context.pages()) {
      console.error(`Fusero page ${index}: ${page.url()}`);
      console.error((await page.locator("body").innerText()).slice(-2500));
    }
  throw error;
} finally {
  try {
    const collected = await Promise.allSettled(
      [...coverage.values()].map((finish) => finish()),
    );
    const failures = collected.filter((result) => result.status === "rejected");
    if (succeeded && failures.length)
      throw new AggregateError(
        failures.map((result) => result.reason),
        "Fusero coverage collection failed",
      );
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
    await browser.close();
    await server?.stop();
  }
}
