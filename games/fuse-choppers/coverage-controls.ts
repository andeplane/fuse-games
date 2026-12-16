import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";
import { openTopMenu } from "../../scripts/lib/top-menu.js";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

// The menu keeps keydown out of the game but lets keyup through so held
// controls release. Capture both events, then inspect cancellation after dispatch.
async function keyCapture(page: Page) {
  const keys = await page.evaluateHandle(() => {
    const events: KeyboardEvent[] = [];
    const delivered: string[] = [];
    const listeners = new AbortController();
    for (const type of ["keydown", "keyup"] as const) {
      window.addEventListener(
        type,
        (event) => {
          if (event.code === "KeyW") events.push(event);
        },
        { capture: true, signal: listeners.signal },
      );
      window.addEventListener(
        type,
        (event) => {
          if (event.code === "KeyW") delivered.push(type);
        },
        { signal: listeners.signal },
      );
    }
    return { listeners, events, delivered };
  });
  try {
    await page.keyboard.down("KeyW");
    try {
      await page.keyboard.down("KeyW");
    } finally {
      await page.keyboard.up("KeyW");
    }
    await openTopMenu(page);
    await page.keyboard.press("KeyW");
    assert.deepEqual(
      await keys.evaluate(({ events }) =>
        events.map((event) =>
          [event.type, event.repeat, event.defaultPrevented].join("/"),
        ),
      ),
      [
        "keydown/false/true",
        "keydown/true/true",
        "keyup/false/true",
        "keydown/false/false",
        "keyup/false/false",
      ],
    );
    assert.deepEqual(await keys.evaluate(({ delivered }) => delivered), [
      "keydown",
      "keydown",
      "keyup",
      "keyup",
    ]);
  } finally {
    await keys.evaluate((record) => record.listeners.abort());
    await keys.dispose();
  }
}

async function mouseCapture(page: Page) {
  const canvas = page.locator(".fc-canvas");
  const capture = await canvas.evaluateHandle((element) => {
    const events: string[] = [];
    for (const type of ["gotpointercapture", "lostpointercapture"]) {
      element.addEventListener(type, () => events.push(type), { once: true });
    }
    return events;
  });
  try {
    await canvas.hover();
    await page.mouse.down();
    try {
      await page.mouse.move(1, 1);
    } finally {
      await page.mouse.up();
    }
    assert.deepEqual(await capture.jsonValue(), [
      "gotpointercapture",
      "lostpointercapture",
    ]);
  } finally {
    await capture.dispose();
  }
}

async function fly(page: Page, base: string) {
  await page.goto(base + "fusechoppers/?mute&lift=thrust&combat=off");
  await openPlayOptions(page, "single");
  await page.locator('main[data-phase="play"][data-flying="true"]').waitFor();
  await mouseCapture(page);
  await keyCapture(page);
  await page.locator(".fui-game-menu-lobby").click();
  await page.locator('main[data-screen="lobby"]').waitFor();
  await button(page, "TAKE OFF").waitFor();
}

async function moveSeat(host: Page, guest: Page, base: string) {
  await host.goto(base + "fusechoppers/?mute");
  await openPlayOptions(host);
  await button(host, "Host room").click();
  await host.waitForURL((u) => u.searchParams.has("room"));
  await takeHostSeat(host, "Ada");
  await guest.goto(host.url());
  await takeHostSeat(guest, "Bo");
  const seats = host.locator(".fui-slot-occupant");
  await seats.nth(1).getByText("Bo").waitFor();
  await button(guest, "Sit here").first().click();
  await seats.nth(2).getByText("Bo").waitFor();
}

async function changeRoster(host: Page, guest: Page) {
  await button(host, "Add AI").first().click();
  const bot = guest.getByText("AI PILOT", { exact: true });
  await bot.waitFor({ state: "attached" });
  await button(host, "Remove bot").click();
  await bot.waitFor({ state: "detached" });
  await guest.getByRole("heading", { name: "Players 2 / 5" }).waitFor();
}

async function launchDisplay(host: Page) {
  const code = new URL(host.url()).searchParams.get("room");
  assert.ok(code);
  await host.getByRole("checkbox", { name: /Shared TV/ }).check();
  const [screen] = await Promise.all([
    host.context().waitForEvent("page"),
    button(host, "OPEN TV SCREEN").click(),
  ]);
  const errors: string[] = [];
  screen.on("pageerror", (error) => errors.push(error.message));
  try {
    await screen.locator(".fui-slot-occupant").nth(2).getByText("Bo").waitFor();
    const params = new URL(screen.url()).searchParams;
    assert.equal(params.get("room"), code);
    assert.equal(params.get("display"), "1");
    assert.ok(params.has("mute"));
    assert.equal(await button(screen, "TAKE OFF").count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await screen.close();
  }
}

async function checkFlights(browser: Browser, base: string) {
  const errors: string[] = [];
  async function sample() {
    const page = await browser.newPage({
      viewport: { width: 1400, height: 900 },
    });
    page.on("pageerror", (error) => errors.push(error.message));
    const finish = await startGameCoverage(page, { gameId: "fuse-choppers" });
    return { page, finish };
  }
  const host = await sample();
  const solo = await sample();
  await fly(solo.page, base);
  await solo.finish();
  await solo.page.goto("about:blank");
  const guest = await sample();
  await moveSeat(host.page, guest.page, base);
  await changeRoster(host.page, guest.page);
  await launchDisplay(host.page);
  assert.deepEqual(errors, []);
  await Promise.all([host.finish(), guest.finish()]);
}

const base = process.env.ONLINE_URL;
if (!base || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(base))
  throw new Error("Expected a local service URL");
const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  await checkFlights(browser, base);
} finally {
  await browser.close();
}
