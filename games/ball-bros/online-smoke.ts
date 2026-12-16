import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import type { Page } from "playwright";
import { launchSelected } from "../../scripts/lib/browser.js";
import { startGameCoverage } from "../../scripts/lib/game-browser-coverage.js";
import { openPlayOptions, takeHostSeat } from "../../scripts/lib/main-menu.js";
import { topMenuToggle } from "../../scripts/lib/top-menu.js";

// Real room service + WebRTC, no injected game state or accelerated clocks.
const origin = process.env.ONLINE_URL ?? "http://localhost:8792/";
const url = new URL("ball-bros/?mute", origin).href;
const browser = await launchSelected("chrome");
const errors: string[] = [];
const contexts = await Promise.all([
  browser.newContext({ viewport: { width: 1440, height: 1000 } }),
  browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  }),
  browser.newContext({ viewport: { width: 1440, height: 1000 } }),
]);
const [host, guest, tv] = await Promise.all(contexts.map((c) => c.newPage()));
const tabs = [host!, guest!, tv!];
const finishCoverage = await Promise.all(
  tabs.map((page) => startGameCoverage(page, { gameId: "ball-bros" })),
);
for (const page of tabs) page.on("pageerror", (e) => errors.push(e.message));
await mkdir("artifacts", { recursive: true });
const phase = (p: Page, value: string, timeout = 30000) =>
  p.waitForFunction(
    (v) => document.querySelector<HTMLElement>("#app")?.dataset.phase === v,
    value,
    { timeout },
  );
async function join(page: Page, name: string) {
  await takeHostSeat(page, name);
  await page.locator(".fui-roster-name", { hasText: name }).waitFor();
}
const hostRoom = (page: Page) =>
  page.getByRole("button", { name: "Host room", exact: true });
const arena = (page: Page) => page.getByRole("combobox", { name: "ARENA" });
/** Reconnect and Main menu sit in the header's game menu. */
async function fromGameMenu(page: Page, name: string) {
  await (await topMenuToggle(page)).click();
  await page
    .getByRole("dialog", { name: "Game menu", exact: true })
    .getByRole("button", { name, exact: true })
    .click();
}
async function addBot(page: Page) {
  await page
    .locator(".fui-room-open-slot")
    .getByRole("button", { name: "Add AI", exact: true })
    .first()
    .click();
}
async function createAndJoin(a: Page, b: Page) {
  // Refused room creation keeps a working retry; no credentials enter links.
  await a.route(
    "**/api/rooms?gameId=ball-bros",
    (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "Try again shortly" }),
      }),
    { times: 1 },
  );
  await a.goto(url);
  // The landing keeps the arena under Settings; the room keeps it under Room settings.
  await a.getByRole("button", { name: "Room settings", exact: true }).click();
  await arena(a).selectOption("ricochet");
  await a.keyboard.press("Escape");
  await openPlayOptions(a);
  await hostRoom(a).click();
  await a
    .locator(".fui-menu-error", { hasText: "Try again shortly" })
    .waitFor();
  await hostRoom(a).click();
  await a.waitForURL(/room=/);
  const code = new URL(a.url()).searchParams.get("room")!;
  await a.locator(".fui-room-count", { hasText: "0 / 5" }).waitFor();
  await join(a, "Alice");
  let guestCreates = 0;
  b.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/rooms"
    )
      guestCreates++;
  });
  await b.goto(url);
  await openPlayOptions(b, "join");
  const roomCode = b.getByPlaceholder("Room code");
  const missing = code === "000000" ? "000001" : "000000";
  await roomCode.fill(missing);
  await roomCode.press("Enter");
  await b.getByRole("alert").filter({ hasText: "Room not found" }).waitFor();
  assert.equal(await roomCode.inputValue(), missing);
  assert.equal(
    await roomCode.evaluate((input) => input.matches(":focus")),
    true,
  );
  assert.equal(await b.locator(".fui-invite").count(), 0);
  await roomCode.fill(code.toLowerCase());
  await b
    .getByRole("dialog", { name: "Join room" })
    .getByRole("button", { name: "JOIN ROOM", exact: true })
    .click();
  await b
    .locator(".fui-room-open-slot")
    .getByRole("button", { name: "Join", exact: true })
    .first()
    .waitFor();
  assert.equal(await b.locator(".fui-room-code").innerText(), code);
  assert.equal(
    await b.getByRole("button", { name: "Add AI", exact: true }).count(),
    0,
  );
  await join(b, "Bob");
  await a.locator(".fui-roster-name", { hasText: "Bob" }).waitFor();
  assert.equal(guestCreates, 0, "joining by code never creates a room");
}
async function syncSettings(a: Page, b: Page) {
  for (const page of [a, b])
    await page
      .getByRole("button", { name: "Room settings", exact: true })
      .click();
  await arena(a).selectOption("crossfire");
  await arena(b).waitFor();
  assert.equal(await arena(b).isDisabled(), true);
  await arena(a).selectOption("ricochet");
  await b.waitForFunction(
    () =>
      (document.querySelector(".room-panel .map-select") as HTMLSelectElement)
        ?.value === "ricochet",
  );
  for (const page of [a, b]) await page.keyboard.press("Escape");
  for (let count = 3; count <= 5; count++) {
    await addBot(a);
    await a.waitForFunction(
      (n) => document.querySelectorAll(".fui-roster-name").length === n,
      count,
    );
  }
  await a.screenshot({
    path: "artifacts/ball-bros-online-lobby.png",
    fullPage: true,
  });
  assert.equal(
    await b
      .getByRole("button", { name: "START MATCH", exact: true })
      .isVisible(),
    false,
  );
}
async function playAndReload(a: Page, b: Page) {
  await a.getByRole("button", { name: "START MATCH", exact: true }).click();
  await Promise.all([phase(a, "running"), phase(b, "running")]);
  assert.equal(await a.locator(".map-name").innerText(), "RICOCHET REACTOR");
  assert.equal(await b.locator(".map-name").innerText(), "RICOCHET REACTOR");
  await a.keyboard.down("KeyD");
  await a.keyboard.down("KeyW");
  await b.getByRole("button", { name: "OUT ↑", exact: true }).tap();
  await a.getByText("GET READY · 1", { exact: true }).waitFor();
  await a.keyboard.up("KeyD");
  await a.keyboard.up("KeyW");
  await a.getByText("SPACE TO LAUNCH", { exact: true }).waitFor();
  await a.keyboard.press("Space");
  await b.getByRole("button", { name: "LAUNCH", exact: true }).tap();
  assert.match(await b.locator(".controller-identity").innerText(), /P2 BOB/);
  await b.reload();
  await phase(b, "running");
  // Individual-device fullscreen hides this label. The restored identity and
  // the available driving control together show that Bob owns the live seat.
  await b
    .locator(".controller-identity", { hasText: "P2 BOB" })
    .waitFor({ state: "attached" });
  await b.getByRole("button", { name: "OUT ↑", exact: true }).waitFor();
  assert.equal(
    await b.getByPlaceholder("Your name").isVisible(),
    false,
    "reload restores the existing live seat",
  );
  await a.screenshot({
    path: "artifacts/ball-bros-online-arena.png",
    fullPage: true,
  });
}
async function rematch(a: Page, b: Page) {
  await Promise.all([phase(a, "over", 140000), phase(b, "over", 140000)]);
  assert.equal(
    await a
      .locator(".fui-results:not([hidden]) .fui-results-victory h2")
      .innerText(),
    await b
      .locator(".fui-results:not([hidden]) .fui-results-victory h2")
      .innerText(),
  );
  assert.deepEqual(
    await a.locator(".scorecard strong").allTextContents(),
    await b.locator(".scorecard strong").allTextContents(),
  );
  await a.locator('.fui-results-actions button[data-action="rematch"]').click();
  await Promise.all([phase(a, "running"), phase(b, "running")]);
  console.log(
    "PASS individual: create retry, lobby/bots, two real peers, controls, reload recovery, agreed result and rematch.",
  );
  // Creator leaves during a match. The remaining peer continues without a new room.
  await fromGameMenu(a, "MAIN MENU");
  await a.locator(".fui-main-menu").waitFor();
  await phase(b, "running");
  await b.waitForFunction(
    () => document.querySelector(".clock")?.textContent !== "02:00",
  );
  await fromGameMenu(b, "MAIN MENU");
  await b.locator(".fui-main-menu").waitFor();
}
async function shareTV(a: Page, b: Page, display: Page) {
  await openPlayOptions(a);
  await hostRoom(a).click();
  await a.waitForURL(/room=/);
  // Named viewers take a seat on arrival, including a returning room creator.
  await a.locator(".fui-roster-name", { hasText: "Alice (you)" }).waitFor();
  await a.locator(".fui-room-count", { hasText: "1 / 5" }).waitFor();
  assert.equal(await a.locator(".fui-slot-admission[open]").isVisible(), false);
  const sharedCode = new URL(a.url()).searchParams.get("room")!;
  await a.getByLabel("Shared TV: phones are the controllers").check();
  const openedScreen = contexts[0]!.waitForEvent("page");
  await a.getByRole("button", { name: "OPEN TV SCREEN" }).click();
  const screen = await openedScreen;
  await screen.waitForURL(/display=1/);
  const tvUrl = screen.url();
  assert.ok(tvUrl && !tvUrl.includes("token"));
  await screen.close();
  await display.goto(tvUrl!);
  await display.locator(".fui-roster-name", { hasText: "Alice" }).waitFor();
  assert.equal(await display.getByPlaceholder("Your name").isVisible(), false);
  await b.goto(`${url}&room=${sharedCode}`);
  await b.locator(".fui-roster-name", { hasText: "Bob" }).waitFor();
  await a.locator(".fui-roster-name", { hasText: "Bob" }).waitFor();
  await a.getByRole("button", { name: "START MATCH", exact: true }).click();
  await Promise.all([
    phase(a, "running"),
    phase(b, "running"),
    phase(display, "running"),
  ]);
  await b.locator("#app.controller-mode").waitFor();
  await display.locator("#app.display-mode").waitFor();
  assert.equal(await display.locator(".pad").first().isVisible(), false);
  assert.equal(await b.locator(".canvas-host").isVisible(), false);
  await b.getByRole("button", { name: "OUT ↑", exact: true }).tap();
  await b.getByRole("button", { name: "RIGHT ↷", exact: true }).tap();
  await b.screenshot({
    path: "artifacts/ball-bros-controller.png",
    fullPage: true,
  });
  await display.screenshot({
    path: "artifacts/ball-bros-display.png",
    fullPage: true,
  });
  assert.ok(
    await b.evaluate(() => document.documentElement.scrollWidth <= 390),
  );
  const pad = await b
    .getByRole("button", { name: "LAUNCH", exact: true })
    .boundingBox();
  assert.ok(pad && pad.y + pad.height <= 844, "controller fits phone height");
  assert.equal(
    await display.locator(".scorecard:not([hidden])").count(),
    2,
    "display has no player slot",
  );
  console.log(
    "PASS shared: credential-free invitation, TV without a seat, phone controls and viewport fit.",
  );
}
async function refuseStorage() {
  const blocked = await browser.newContext({
    viewport: { width: 1100, height: 900 },
  });
  // Browser impairment only: emulate a browser refusing storage. No game state is injected.
  await blocked.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage blocked", "SecurityError");
      },
    });
  });
  const privatePage = await blocked.newPage();
  privatePage.on("pageerror", (e) => errors.push(e.message));
  await privatePage.goto(url);
  await openPlayOptions(privatePage);
  await hostRoom(privatePage).click();
  await privatePage.waitForURL(/room=/);
  await join(privatePage, "Private");
  await addBot(privatePage);
  await privatePage
    .locator(".fui-roster-name", { hasText: "Sparks" })
    .waitFor();
  await fromGameMenu(privatePage, "RECONNECT");
  // Alone, reconnect starts a fresh lobby; the page-local name restores the creator's seat without storage.
  await privatePage
    .locator(".fui-roster-name", { hasText: "Private (you)" })
    .waitFor();
  await privatePage.locator(".fui-room-count", { hasText: "1 / 5" }).waitFor();
  assert.equal(
    await privatePage
      .getByRole("button", { name: "START MATCH", exact: true })
      .isVisible(),
    true,
  );
  await privatePage.screenshot({
    path: "artifacts/ball-bros-private-room.png",
    fullPage: true,
  });
  await blocked.close();
}
try {
  const a = host!,
    b = guest!,
    display = tv!;
  await createAndJoin(a, b);
  await syncSettings(a, b);
  await playAndReload(a, b);
  await rematch(a, b);
  await shareTV(a, b, display);
  await refuseStorage();
  assert.deepEqual(errors, []);
  console.log(
    "PASS storage refusal: creator identity survives room entry and same-page reconnect.",
  );
  await Promise.all(finishCoverage.map((finish) => finish()));
} catch (error) {
  await Promise.all(
    tabs.map((p, i) =>
      p
        .screenshot({
          path: `artifacts/ball-bros-online-failure-${i}.png`,
          fullPage: true,
        })
        .catch(() => {}),
    ),
  );
  throw error;
} finally {
  await browser.close();
}
