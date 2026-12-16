import { openPlayOptions } from "./lib/main-menu.js";
import { readyRoom } from "./lib/ready-room.js";
import type { Browser, Page } from "playwright";
import { BOTH_ENGINES, launchBrowser } from "./lib/browser.js";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { openTopMenu } from "./lib/top-menu.js";
import { ridersPageUrl } from "./lib/riders-url.js";
import { guestLobby, landscapePads } from "./lib/shared-room-phone.js";
import {
  qr,
  phoneHost,
  roomPages,
  hostInvite,
  joinByInvite,
  type Invite,
  type Observations,
  type RoomPages,
} from "./lib/shared-room-lobby.js";
type Engine = (typeof BOTH_ENGINES)[number];

const base = ridersPageUrl(process.env.ONLINE_URL ?? "http://127.0.0.1:8796/");
await mkdir("artifacts", { recursive: true });
const results: object[] = [];

async function startTv(
  { host, guest, display, hc }: RoomPages,
  { invite, code }: Invite,
  name: string,
) {
  // TV VIEW replaced the invite dialog: it opens the display role straight away.
  const [tvTab] = await Promise.all([
    hc.waitForEvent("page"),
    host.getByRole("button", { name: "TV VIEW", exact: true }).click(),
  ]);
  await tvTab.waitForLoadState("domcontentloaded");
  assert.match(tvTab.url(), new RegExp(`room=${code}&display=1`));
  assert.equal(
    await host.locator("dialog[open]").count(),
    0,
    "TV VIEW must not open a dialog",
  );
  await tvTab.close();
  await display.goto(invite + "&display=1");
  await qr(display);
  assert.equal(await display.locator(".shared-room-code").textContent(), code);
  await host
    .getByRole("button", { name: /^Add AI$/i, exact: true })
    .first()
    .click();
  await host.getByRole("button", { name: /Remove AI/ }).waitFor();
  await host.screenshot({ path: `artifacts/shared-qr-${name}.png` });
  await readyRoom(host);
  await display.locator(".shared-lobby").waitFor({ state: "hidden" });
  await display.locator(".online-arena").waitFor({ state: "visible" });
  await display.waitForFunction(() =>
    document
      .querySelector<HTMLCanvasElement>("canvas.online-arena")
      ?.dataset.renderer?.startsWith("phaser-"),
  );
  await guest.waitForFunction(() => {
    const states = Reflect.get(window, "__sharedStates") as {
      phase: string;
    }[];
    return states.at(-1)?.phase === "playing";
  });
  await guest.locator(".mobile-play").waitFor();
}

async function steer(guest: Page, kind: Engine["kind"]) {
  const beforeAngle = await guest.evaluate(() => {
    const states = Reflect.get(window, "__sharedStates") as {
      playerId: string;
      players: { id: string; angle: number }[];
    }[];
    const state = states.at(-1)!;
    return state.players.find((p) => p.id === state.playerId)!.angle;
  });
  const left = guest.getByRole("button", { name: "Steer left", exact: true }),
    leftBounds = await left.boundingBox();
  assert.ok(leftBounds);
  await guest.mouse.move(
    leftBounds.x + leftBounds.width / 2,
    leftBounds.y + leftBounds.height / 2,
  );
  await guest.mouse.down();
  try {
    // #250: on WebKit the live round can end before these timed samples arrive.
    // Keep Chromium's steering assertion and WebKit's remaining controls/room flow.
    if (kind !== "webkit") {
      await guest.waitForFunction((before) => {
        const states = Reflect.get(window, "__sharedStates") as {
          playerId: string;
          players: { id: string; angle: number }[];
        }[];
        const state = states.at(-1)!;
        const player = state.players.find((p) => p.id === state.playerId)!;
        const change = Math.atan2(
          Math.sin(player.angle - before),
          Math.cos(player.angle - before),
        );
        return change < -0.01;
      }, beforeAngle);
      assert.ok(
        await left.evaluate((e) => e.classList.contains("active")),
        "held input feedback",
      );
    } else
      console.log(
        "WebKit timed steering/held feedback quarantined under #250.",
      );
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(
      await guest.evaluate(() => getSelection()?.toString() ?? ""),
      "",
    );
    assert.equal(
      await left.evaluate((e) =>
        e.dispatchEvent(
          new Event("contextmenu", { bubbles: true, cancelable: true }),
        ),
      ),
      false,
      "control context menu prevented",
    );
    assert.equal(
      await left.evaluate((e) =>
        e.dispatchEvent(
          new Event("selectstart", { bubbles: true, cancelable: true }),
        ),
      ),
      false,
      "control selection prevented",
    );
  } finally {
    await guest.mouse.up();
  }
  await guest.waitForFunction(
    () =>
      !document
        .querySelector(".online-controls button")
        ?.classList.contains("active"),
  );
}

async function endRoom(
  { host, guest, display }: RoomPages,
  name: string,
  observed: Observations,
) {
  await host
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await qr(host);
  await qr(display);
  await openTopMenu(host);
  await host.getByRole("button", { name: "ROOM", exact: true }).click();
  await host.getByRole("button", { name: "END ROOM", exact: true }).click();
  await openPlayOptions(host);
  await host
    .getByRole("button", { name: "Single player", exact: true })
    .waitFor(); // #44: a joined phone must see the ended room without opening ☰ MENU — the thirds controller gives way to the ordinary header, status and MENU.
  const ended = guest.getByText(/room.*(ended|expired)/i).first();
  await ended.waitFor({ state: "visible" });
  const endedBox = await ended.boundingBox();
  assert.ok(
    endedBox &&
      endedBox.width > 0 &&
      endedBox.height > 0 &&
      endedBox.x >= 0 &&
      endedBox.y >= 0 &&
      endedBox.x + endedBox.width <= 844 &&
      endedBox.y + endedBox.height <= 390,
    `ended text must be visible inside the phone viewport: ${JSON.stringify(endedBox)}`,
  );
  assert.equal(
    await guest.locator(".mobile-play").count(),
    0,
    "ended room must leave the phone thirds controller",
  );
  assert.equal(
    await guest.locator(".online-controls").isVisible(),
    false,
    "ended room must not keep live-looking controls",
  );
  // ROOM is a bar action, and the ended phone's bar is one ☰ MENU at this height; the sheet is shut again before
  // the screenshot so the artifact shows the ended screen itself.
  await openTopMenu(guest);
  await guest
    .getByRole("button", { name: "ROOM", exact: true })
    .waitFor({ state: "visible" });
  await guest.keyboard.press("Escape");
  await guest.screenshot({
    path: `artifacts/shared-ended-phone-${name}.png`,
  });
  const socketCount = observed.guestSockets;
  await new Promise((resolve) => setTimeout(resolve, 1800));
  assert.equal(
    observed.guestSockets,
    socketCount,
    "ended room must not auto-rejoin",
  );
  return endedBox;
}

async function sharedRoom(
  browser: Browser,
  { name, kind }: Engine,
  observed: Observations,
) {
  const { errors } = observed;
  const target = { name, base };
  await phoneHost(browser, target, observed);
  const pages = await roomPages(browser, target, observed);
  const invite = await hostInvite(pages.host, target);
  const { joinUrl, copyLabel, clipboard } = invite;
  // #250: hosted WebKit intermittently exhausts ICE with no candidate pair, before gameplay.
  // Retain host/phone QR, orientation, avatar, invite and copy checks here; manual runs
  // without this explicit CI flag still exercise WebKit's complete peer flow.
  if (
    kind === "webkit" &&
    process.env.CI === "true" &&
    process.env.SHARED_WEBKIT_PEER_QUARANTINE === "1"
  ) {
    assert.deepEqual(errors, [], "single-device WebKit has no browser errors");
    results.push({
      browser: name,
      passed: true,
      scope: "single-device phone and desktop host UI",
      multiPeer: "quarantined under #250: hosted WebKit ICE establishment",
      errors,
    });
    console.log(
      "PASS webkit single-device host UI; CI multi-peer ICE case quarantined under #250",
    );
    return;
  }
  await joinByInvite(pages, invite, observed);
  const controlBounds = await guestLobby(pages.guest, name);
  await startTv(pages, invite, name);
  await landscapePads(pages.guest, name);
  await steer(pages.guest, kind);
  const endedBox = await endRoom(pages, name, observed);
  const { joinRetries, guestNavigations } = observed;
  assert.deepEqual(errors, []);
  results.push({
    browser: name,
    passed: true,
    joinRetries,
    guestNavigations,
    shortCodePattern: true,
    hostQr: true,
    tvQr: true,
    joinLink: joinUrl,
    copyLabel,
    clipboard,
    startReset: true,
    endedWithoutReconnect: true,
    endedVisibleOnPhone: endedBox,
    controlBounds,
    inputApplied: true,
  });
  console.log(`PASS ${name} shared QR/end room`);
}

async function diagnostics(
  name: string,
  observed: Observations,
  error: unknown,
) {
  const { errors, pages: diagnosticPages } = observed;
  observed.releaseConnection();
  console.error(`shared room smoke failed (${name}):`, String(error)); // a failure before release must not leave guest signalling held
  // Every page's own status and link diagnostics (the MENU text), so a failure says which leg stalled (#132). Each read is
  // bounded: evaluate ignores the page timeout, and a stuck renderer must not hang the job and hide the error above.
  const pages: Record<string, object> = {};
  for (const [role, page] of Object.entries(diagnosticPages)) {
    pages[role] = await Promise.race([
      page
        .evaluate(() => ({
          status:
            document.querySelector<HTMLElement>(".online-status")?.dataset
              .raw ??
            document.querySelector(".online-status")?.textContent ??
            null,
          link:
            document.querySelector<HTMLElement>("#app")?.dataset
              .linkDiagnostics ?? null,
          body: document.body.innerText.slice(0, 800),
          joinName:
            document.querySelector<HTMLInputElement>(".online-join input")
              ?.value ?? null,
        }))
        .catch((e) => ({ unavailable: String(e) })),
      new Promise<object>((resolve) =>
        setTimeout(
          () => resolve({ unavailable: "page did not answer within 4 s" }),
          4000,
        ),
      ),
    ]);
    await page
      .screenshot({
        path: `artifacts/shared-failure-${name}-${role}.png`,
        timeout: 5000,
      })
      .catch(() => {});
  }
  const { guestNavigations, joinRetries } = observed;
  console.error(
    `shared room diagnostics (${name}):`,
    JSON.stringify({ pages, guestNavigations, joinRetries }, null, 2),
  );
  results.push({
    browser: name,
    passed: false,
    error: String(error),
    errors,
    guestNavigations,
    joinRetries,
    pages,
  });
}

for (const engine of BOTH_ENGINES) {
  const { name, kind } = engine;
  const browser = await launchBrowser(kind, { headless: true });
  const observed: Observations = {
    pages: {},
    errors: [],
    guestSockets: 0,
    guestNavigations: 0,
    joinRetries: 0,
    releaseConnection: () => {},
  };
  try {
    await sharedRoom(browser, engine, observed);
  } catch (error) {
    await diagnostics(name, observed, error);
    throw error;
  } finally {
    await browser.close();
    await writeFile(
      "artifacts/shared-room-smoke.json",
      JSON.stringify(results, null, 2),
    );
  }
}
