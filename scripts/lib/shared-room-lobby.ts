/** Rider roles and invitation checks before the TV starts the match. */
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import { resizeSmokeViewport } from "./browser.js";
import { openPlayOptions, takeHostSeat } from "./main-menu.js";
import { checkPhoneLobby } from "./shared-room-phone.js";
import { smokeTimeout } from "../smoke-timeout.js";

interface LobbyTarget {
  name: string;
  base: string;
}
// WebKit reports a fast-channel send on a transport that just died as an uncaught page error, although
// PeerTransport.sendFast gates on connection state and catches the throw (flaky-test epic #250; the same
// filter as online-smoke.ts). Every other page error still fails the smoke.
const benign = (e: Error) =>
  /Error sending (binary data|string) through RTCDataChannel/.test(e.message);
export async function qr(page: Page) {
  await page.locator(".shared-lobby").waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const image = document.querySelector<HTMLImageElement>(".shared-lobby img");
    return image?.complete && image.naturalWidth > 0;
  });
}

export interface Observations {
  pages: Record<string, Page>;
  errors: string[];
  guestSockets: number;
  guestNavigations: number;
  joinRetries: number;
  releaseConnection: () => void;
}

async function phoneLobby(phone: Page, { base, name }: LobbyTarget) {
  await phone.goto(base);
  await openPlayOptions(phone);
  await phone.getByRole("button", { name: "Host room", exact: true }).click();
  await phone.waitForURL(/room=/);
  await takeHostSeat(phone, "Phone host");
  await phone
    .locator(".phone-lobby .shared-lobby")
    .waitFor({ state: "visible" });
  await qr(phone);
  const phoneCode = new URL(phone.url()).searchParams.get("room")!;
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
    { width: 320, height: 568 },
  ]) {
    await resizeSmokeViewport(phone, viewport);
    await checkPhoneLobby(phone, phoneCode);
    await phone.screenshot({
      path: `artifacts/shared-phone-host-${name}-${viewport.width}x${viewport.height}.png`,
    });
  }
  // The head is changed in the room, on the seat this phone already holds: AVATAR opens the grid, a pick closes
  // it, and the phone's own row wears it.
  await phone.getByRole("button", { name: "AVATAR", exact: true }).click();
  await phone.getByRole("button", { name: "Owl", exact: true }).click();
  await phone
    .locator(".room-rider .avatar-portrait[data-avatar-id=owl]")
    .waitFor();
  assert.equal(
    await phone
      .getByRole("dialog", { name: "Avatar", exact: true })
      .isVisible(),
    false,
    "a pick closes the grid again",
  );
}

// These isolated profiles compare the address bar with the shareable QR link.
// ?mute is deliberately omitted from that link, so set sound off in each
// temporary profile and leave the exact invitation URL intact.
function silentProfile(base: string) {
  return {
    cookies: [],
    origins: [
      {
        origin: new URL(base).origin,
        localStorage: [
          {
            name: "fuse-riders-audio",
            value: JSON.stringify({ muted: { music: true, effects: true } }),
          },
        ],
      },
    ],
  };
}

// #134/#138: a host on a phone gets the phone lobby — its own rider controls, QR card, one menu and every host
// action on screen — in both orientations. This block creates an "each device" room (it picks no mode), so the
// phone is seated on arrival; the shared-TV host further down is the one that still chooses TV or rider.
export async function phoneHost(
  browser: Browser,
  target: LobbyTarget,
  observed: Observations,
) {
  const { errors } = observed;
  const pc = await browser.newContext({
    storageState: silentProfile(target.base),
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await pc.newPage();
  observed.pages = { phone };
  phone.setDefaultTimeout(smokeTimeout(25000));
  phone.on("pageerror", (e) => {
    if (!benign(e)) errors.push(`phone: ${e.stack ?? e.message}`);
  });
  try {
    await phoneLobby(phone, target);
  } finally {
    await pc.close();
  }
}

export async function roomPages(
  browser: Browser,
  { name, base }: LobbyTarget,
  observed: Observations,
) {
  const { errors } = observed;
  const hc = await browser.newContext({
      storageState: silentProfile(base),
      viewport: { width: 1280, height: 800 },
      ...(name === "chrome"
        ? { permissions: ["clipboard-read", "clipboard-write"] }
        : {}),
    }),
    gc = await browser.newContext({
      storageState: silentProfile(base),
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    }),
    dc = await browser.newContext({
      storageState: silentProfile(base),
      viewport: { width: 1280, height: 800 },
    });
  const host = await hc.newPage(),
    guest = await gc.newPage(),
    display = await dc.newPage();
  observed.pages = { host, guest, display };
  for (const [role, page] of Object.entries(observed.pages)) {
    page.setDefaultTimeout(smokeTimeout(25000));
    page.on("pageerror", (e) => {
      if (!benign(e)) errors.push(`${role}: ${e.stack ?? e.message}`);
    });
  }
  guest.on("websocket", () => observed.guestSockets++);
  guest.on("framenavigated", (frame) => {
    if (frame === guest.mainFrame()) observed.guestNavigations++;
  });
  // The room is the join screen: the guest is seated under the name this browser remembers, so it is seeded rather
  // than typed into a form that is no longer in the way (`docs/design/room-is-the-join-screen.md`).
  await guest.addInitScript(() =>
    localStorage.setItem("fuse-riders-player-name", "QR guest"),
  );
  return { host, guest, display, hc };
}

export type RoomPages = Awaited<ReturnType<typeof roomPages>>;

export async function hostInvite(host: Page, { base, name }: LobbyTarget) {
  await host.goto(base);
  // The landing radios are visually hidden inside filled labels (#325), so pick the mode the way a rider does: tap the label.
  const sharedMode = host.getByRole("radio", {
    name: "Shared TV",
    exact: true,
  });
  await openPlayOptions(host);
  await host.locator(".landing-mode label", { has: sharedMode }).click();
  assert.equal(await sharedMode.isChecked(), true, "Shared TV is selected");
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  const invite = host.url(),
    code = new URL(invite).searchParams.get("room")!;
  assert.match(code, /^[A-Z0-9]{6}$/);
  await qr(host);
  assert.equal(await host.locator(".shared-room-code").textContent(), code);
  assert.equal(await host.locator(".online-arena").isVisible(), true);
  assert.ok(
    await host
      .locator(".online-arena")
      .evaluate((element) => getComputedStyle(element).filter.includes("blur")),
    "lobby retains the blurred scene",
  );
  // The lobby hands out the join link as text next to the QR, and COPY reports what it managed to do (the clipboard is unavailable on some headless browsers).
  const joinUrl = (await host.locator(".room-qr-url").textContent())!;
  assert.equal(joinUrl, invite, `lobby link must be the invite: ${joinUrl}`);
  const qrCardBox = (await host.locator(".room-qr-card").boundingBox())!,
    linkBox = (await host.locator(".room-qr-link").boundingBox())!;
  assert.ok(
    linkBox.x >= qrCardBox.x - 1 &&
      linkBox.x + linkBox.width <= qrCardBox.x + qrCardBox.width + 1 &&
      linkBox.y + linkBox.height <= qrCardBox.y + qrCardBox.height + 1,
    `link must sit inside the QR card: ${JSON.stringify({ qrCardBox, linkBox })}`,
  );
  await host.getByRole("button", { name: "COPY LINK", exact: true }).click();
  await host.waitForFunction(
    () => document.querySelector(".room-qr-copy")?.textContent !== "COPY LINK",
  );
  const copyLabel = (await host.locator(".room-qr-copy").textContent())!;
  assert.match(copyLabel, /^(COPIED|COPY FAILED)$/);
  // Only Chromium grants a readable clipboard here, and a blocked read can hang, so the check is bounded and skipped elsewhere.
  const clipboard =
    name === "chrome" && copyLabel === "COPIED"
      ? await Promise.race([
          host
            .evaluate(() => navigator.clipboard.readText())
            .catch(() => "unreadable"),
          new Promise<string>((resolve) =>
            setTimeout(() => resolve("unreadable"), 4000),
          ),
        ])
      : "skipped";
  if (clipboard !== "skipped" && clipboard !== "unreadable")
    assert.equal(
      clipboard,
      invite,
      "COPIED must mean the link is on the clipboard",
    );
  await host.waitForFunction(
    () => document.querySelector(".room-qr-copy")?.textContent === "COPY LINK",
  );
  return { invite, code, joinUrl, copyLabel, clipboard };
}
export type Invite = Awaited<ReturnType<typeof hostInvite>>;

export async function joinByInvite(
  { host, guest }: RoomPages,
  { code, invite }: Invite,
  observed: Observations,
) {
  await guest.addInitScript(() => {
    Reflect.set(window, "__sharedStates", []);
    window.addEventListener("fuse-benchmark", (event) => {
      const detail = (event as CustomEvent).detail;
      if (detail.kind === "snapshot") {
        const states = Reflect.get(window, "__sharedStates") as unknown[];
        states.push(detail);
        if (states.length > 200) states.shift();
      }
    });
  });
  // #132: preserve a partly typed name and focus as peer state finishes booting. Room DOM now builds
  // synchronously without the removed sprite loader. Hold only this guest's incoming signalling messages
  // until typing begins; all messages are then forwarded unchanged and the real peer connection completes.
  let held = true;
  let connected!: () => void;
  const connectionSeen = new Promise<void>((resolve) => {
    connected = resolve;
  });
  await guest.routeWebSocket(
    (url) => url.pathname.endsWith(`/api/rooms/${code}/ws`),
    (ws) => {
      const server = ws.connectToServer();
      const pending: Array<string | Buffer> = [];
      server.onMessage((message) => {
        if (held) pending.push(message);
        else ws.send(message);
      });
      observed.releaseConnection = () => {
        held = false;
        for (const message of pending) ws.send(message);
        pending.length = 0;
      };
      connected();
    },
  );
  await guest.goto(invite + "&benchmark=1", {
    waitUntil: "domcontentloaded",
  });
  let connectionDeadline: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      connectionSeen,
      new Promise<never>((_, reject) => {
        connectionDeadline = setTimeout(
          () => reject(Error("Guest signalling route did not open")),
          smokeTimeout(10000),
        );
      }),
    ]);
  } finally {
    clearTimeout(connectionDeadline);
  }
  // The room is the join screen, so nothing is typed here any more. The guest waits on the boot card, with its
  // connect hint, for as long as the signalling route is held, and seats itself the moment the room answers.
  // #132 — a join that never went out because the form was emptied under it — cannot happen without a form, but the
  // window it happened in is still the risk, so the held connection stays and the seat is what is asserted.
  await guest.locator(".room-boot-note").waitFor({ state: "visible" });
  assert.equal(
    await guest.locator(".room-join").isVisible(),
    false,
    "an arriving guest waits on the boot card, not at a join gate",
  );
  observed.releaseConnection();
  await guest.locator(".room-boot-note").waitFor({ state: "hidden" });
  await host
    .locator(".fui-room-players")
    .getByText("QR guest", { exact: true })
    .waitFor();
  await guest
    .locator(".phone-lobby .shared-lobby")
    .waitFor({ state: "visible" });
  assert.equal(
    await guest.locator(".online-controls").isVisible(),
    false,
    "no thirds in the lobby",
  );
}
