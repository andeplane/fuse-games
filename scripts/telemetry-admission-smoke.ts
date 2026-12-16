import type { Page } from "playwright";
import assert from "node:assert/strict";
import { chromium } from "playwright";

// Exercise the real Vite-served browser adapter without sending data to a service.
const origin = process.env.HOME_URL ?? "http://127.0.0.1:4193";
const ADMISSION_TTL_MS = 3600_000;
const DELIVERY_GRACE_MS = 500;
const DELIVERY_TIMEOUT_MS = 15000;
const browser = await chromium.launch({
  headless: true,
  args: ["--mute-audio"],
});
async function admissionHarness() {
  const context = await browser.newContext();
  let release!: () => void, seen!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const admitted = new Promise<void>((resolve) => {
    seen = resolve;
  });
  let issues = 0,
    delivered = 0,
    hold = true;
  await context.route("**/telemetry-admission-harness*", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Telemetry test</title>",
    }),
  );
  await context.route("**/api/telemetry/session", async (route) => {
    issues++;
    if (hold) {
      seen();
      await held;
    }
    await route.fulfill({
      json: { token: `${Date.now() + ADMISSION_TTL_MS}.test.signature` },
    });
  });
  await context.route("**/api/telemetry/events", async (route) => {
    delivered++;
    const body = route.request().postDataJSON() as { events: { id: string }[] };
    await route.fulfill({
      json: { acknowledgedIds: body.events.map((event) => event.id) },
    });
  });
  const page = await context.newPage();
  return {
    page,
    admitted,
    release() {
      hold = false;
      release();
    },
    get delivered() {
      return delivered;
    },
    get issues() {
      return issues;
    },
  };
}

async function loadAnalytics(page: Page) {
  await page.addScriptTag({
    type: "module",
    content: `import { createBrowserAnalytics } from '/packages/fuse-ui/src/analytics.ts'; window.makeAnalytics = createBrowserAnalytics;`,
  });
  await page.waitForFunction(
    () => typeof Reflect.get(window, "makeAnalytics") === "function",
  );
}

type Harness = Awaited<ReturnType<typeof admissionHarness>>;
async function optOutDuringAdmission(harness: Harness) {
  const { page, admitted } = harness;
  await page.goto(`${origin}/telemetry-admission-harness?analytics=1&mute`);
  await loadAnalytics(page);
  await page.evaluate(() => {
    const make = Reflect.get(window, "makeAnalytics");
    const analytics = make("dice");
    Reflect.set(window, "testAnalytics", analytics);
    analytics.start({});
    analytics.track("App Opened");
  });
  await admitted;
  await page.evaluate(() =>
    Reflect.get(window, "testAnalytics").setOptOut(true),
  );
  harness.release();
  await page.waitForTimeout(DELIVERY_GRACE_MS);
  assert.equal(
    harness.delivered,
    0,
    "no event is sent after opt-out during admission",
  );
}

async function restoreConsent(harness: Harness) {
  const { page } = harness;
  const firstDelivery = page.waitForResponse(
    (response) => response.url().endsWith("/api/telemetry/events"),
    { timeout: DELIVERY_TIMEOUT_MS },
  );
  await page.evaluate(() => {
    const analytics = Reflect.get(window, "testAnalytics");
    analytics.setOptOut(false);
    analytics.track("App Opened");
  });
  await firstDelivery;
  const before = harness.issues;
  await page.reload();
  await loadAnalytics(page);
  const secondDelivery = page.waitForResponse(
    (response) => response.url().endsWith("/api/telemetry/events"),
    { timeout: DELIVERY_TIMEOUT_MS },
  );
  await page.evaluate(() => {
    const analytics = Reflect.get(window, "makeAnalytics")("dice");
    analytics.start({});
    analytics.track("App Opened");
  });
  await secondDelivery;
  assert.equal(harness.issues, before, "reload reuses unexpired admission");
  assert.ok(
    harness.delivered >= 2,
    "events were delivered after consent returned",
  );
}

async function checkOptOutClearsAdmission(page: Page) {
  await page.evaluate(() => {
    const analytics = Reflect.get(window, "makeAnalytics")("dice");
    analytics.setOptOut(true);
  });
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("fuse-metrics-admission")),
    null,
  );
}

try {
  const harness = await admissionHarness();
  await optOutDuringAdmission(harness);
  await restoreConsent(harness);
  await checkOptOutClearsAdmission(harness.page);
  console.log("Telemetry consent and admission reuse passed");
} finally {
  await browser.close();
}
