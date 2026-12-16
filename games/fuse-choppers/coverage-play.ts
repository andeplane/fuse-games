import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";

// In the thrust trial the chopper hovers without input. Check the picture the
// player sees, using the same position probe as the input-latency measurement.
async function flySolo(page: Page, base: string) {
  await page.goto(base + "fusechoppers/?mute&probe&lift=thrust&combat=off");
  await openPlayOptions(page, "single");
  await page.locator('main[data-phase="play"][data-flying="true"]').waitFor();
  assert.equal(
    await page.locator(".fc-card").count(),
    4,
    "pilot and three bots",
  );
  const initial = await page.waitForFunction(
    "Number.isFinite(window.__fuseChoppersProbe?.y) && window.__fuseChoppersProbe",
  );
  const { y } = (await initial.jsonValue()) as { y: number };
  await initial.dispose();
  await page.keyboard.down("KeyW");
  try {
    await page.waitForFunction((start: number) => {
      const position = Reflect.get(window, "__fuseChoppersProbe") as
        { y: number } | undefined;
      return position && position.y < start - 0.15;
    }, y);
  } finally {
    await page.keyboard.up("KeyW");
  }
}

async function oneWinRule(page: Page) {
  await page
    .locator('select[name="wins"] option[value="1"]:checked')
    .waitFor({ state: "attached" });
  assert.equal(await page.locator('select[name="wins"]').inputValue(), "1");
}

async function sharedLobby(host: Page, phone: Page, tv: Page, base: string) {
  await host.goto(base + "fusechoppers/?mute");
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL((where) => where.searchParams.has("room"));
  await takeHostSeat(host, "Ada");
  const invite = new URL(host.url());
  invite.searchParams.set("mute", "");
  await phone.goto(invite.href);
  await takeHostSeat(phone, "Bo");
  await host.locator(".fui-roster-name", { hasText: "Bo" }).waitFor();
  await host
    .getByRole("button", { name: "Room settings", exact: true })
    .click();
  await host.locator('select[name="wins"]').selectOption("1");
  await host.keyboard.press("Escape");
  // Both controls send the full rules. Confirm the guest received the win
  // target before changing the display setting.
  await oneWinRule(phone);
  await host.getByRole("checkbox", { name: /Shared TV/ }).check();
  await host
    .getByRole("button", { name: "OPEN TV SCREEN", exact: true })
    .waitFor();
  await host
    .getByRole("button", { name: "Add AI", exact: true })
    .first()
    .click();
  await phone.locator(".fui-slot-occupant .fui-roster-name").nth(2).waitFor();
  invite.searchParams.set("display", "1");
  await tv.goto(invite.href);
  await tv.locator('main[data-screen="lobby"]').waitFor();
  await tv.locator(".fui-slot-occupant .fui-roster-name").nth(2).waitFor();
  await oneWinRule(tv);
  await host.getByRole("button", { name: "TAKE OFF", exact: true }).click();
}

async function flyOnTv(phone: Page, tv: Page) {
  await phone.locator('main[data-screen="controller"]').waitFor();
  await tv.locator('main[data-screen="play"]').waitFor();
  await tv.locator(".fc-canvas").waitFor();
  assert.equal(await tv.locator(".fc-card").count(), 3);
  const lift = phone.locator(".fc-controller .fc-pad-lift");
  assert.equal(await lift.textContent(), "HOLD TO CLIMB");
  const box = await lift.boundingBox();
  assert.ok(box && box.height > 80);
  await lift.hover();
  await phone.mouse.down();
  try {
    await phone.locator(".fc-controller .fc-pad-lift.held").waitFor();
    await tv.locator('main[data-phase="play"]').waitFor();
  } finally {
    await phone.mouse.up();
  }
  await phone
    .locator(".fc-controller .fc-pad-lift.held")
    .waitFor({ state: "hidden" });
}

async function winner(page: Page) {
  await page.locator('main[data-stage="over"]').waitFor({ timeout: 120000 });
  const result = await page.locator(".fui-results-victory h2").innerText();
  assert.ok(result.length);
  return result;
}

async function checkChoppers(browser: Browser, base: string) {
  const host = await browser.newPage();
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const tv = await browser.newPage();
  const pages = [host, phone, tv];
  const errors: string[] = [];
  for (const page of pages)
    page.on("pageerror", (error) => errors.push(error.message));
  const coverage = await Promise.all(
    pages.map((page) => startGameCoverage(page, { gameId: "fuse-choppers" })),
  );
  await flySolo(host, base);
  await sharedLobby(host, phone, tv, base);
  await flyOnTv(phone, tv);
  const results = await Promise.all(pages.map(winner));
  assert.equal(
    new Set(results).size,
    1,
    "host, phone and TV agree on the result",
  );
  assert.deepEqual(errors, []);
  await Promise.all(coverage.map((finish) => finish()));
  console.log(
    "Solo climbed on input. Two pilots and AI flew on shared TV and agreed on the result.",
  );
}

const base = process.env.ONLINE_URL;
if (!base || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(base))
  throw new Error("Expected a local service URL");
const browser = await launchSelected("chrome", {
  headless: true,
  args: ["--mute-audio"],
});
try {
  await checkChoppers(browser, base);
} finally {
  await browser.close();
}
