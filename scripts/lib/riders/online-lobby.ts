import type { Browser, BrowserContext, Page } from "playwright";
import assert from "node:assert/strict";
import { smokeTimeout } from "../../smoke-timeout.js";
import { openPlayOptions, takeHostSeat } from "../main-menu.js";
import { openTopMenu } from "../top-menu.js";
import { ridersPageUrl } from "../riders-url.js";
import {
  type Room,
  PAGE_TIMEOUT_MS,
  recording,
  watch,
  RIDER_NAME,
} from "./online-session.js";
const phone = {
  viewport: { width: 844, height: 390 },
  isMobile: true,
  hasTouch: true,
} as const;
/**
 * The room is the join screen: a device that opens a room link seats itself, under the name this browser remembers,
 * so the smoke seeds that name rather than filling a form that is no longer in the way
 * (`docs/design/room-is-the-join-screen.md`).
 */
const joinAs = async (
  page: Page,
  { name, url }: { name: string; url: string },
) => {
  await recording(page);
  await page.addInitScript(
    (rider) => localStorage.setItem("fuse-riders-player-name", rider),
    name,
  );
  await page.goto(url + "&benchmark=1");
  await page
    .locator(".fui-room-players")
    .locator(":is(.room-rider strong, .online-score-name)")
    .filter({ hasText: name })
    .first()
    .waitFor();
  await page
    .locator(".room-ready-button:not([hidden])")
    .waitFor({ state: "attached" });
};
const rosterHas = (page: Page, name: string) =>
  page
    .locator(":is(.online-roster,.fui-room-players):visible")
    .locator(RIDER_NAME)
    .filter({ hasText: name })
    .first()
    .waitFor();
async function playRadio(host: Page) {
  // A player starts the radio explicitly; ordinary navigation must leave idle music paused.
  await openTopMenu(host);
  await host.getByRole("button", { name: /^radio$/i }).click();
  assert.equal(
    await host.evaluate(() =>
      [...document.querySelectorAll("audio")].every((audio) => audio.paused),
    ),
    true,
  );
  await host
    .getByRole("dialog", { name: /^radio$/i })
    .getByRole("button", { name: /^play$/i })
    .click();
  await host.waitForFunction(
    () => !!document.querySelector("audio")?.getAttribute("src"),
  );
  await host.keyboard.press("Escape");
  await host.keyboard.press("Escape");
}

async function hostRoom(host: Page) {
  // CREATE ROOM swaps the landing view for the room in place: a page load would cost the soundtrack, because no
  // browser autoplays before the new page has been tapped. The marker and the same media element are the evidence.
  const music = () =>
    host.evaluate(() => {
      const element = document.querySelector("audio");
      return {
        kept: "kept" in window,
        src: element?.getAttribute("src") ?? null,
        time: element?.currentTime ?? -1,
      };
    });
  await playRadio(host);
  await host.evaluate(() => {
    Reflect.set(window, "kept", true);
  });
  const beforeEnter = await music();
  assert.ok(beforeEnter.src, "the landing page owns a music element");
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  {
    const afterEnter = await music();
    assert.ok(
      afterEnter.kept,
      "CREATE ROOM keeps the document, so the radio keeps playing",
    );
    assert.equal(
      afterEnter.src,
      beforeEnter.src,
      "the room plays the same track the landing page did",
    );
    assert.ok(
      afterEnter.time >= beforeEnter.time,
      `the track never rewinds: ${beforeEnter.time} -> ${afterEnter.time}`,
    );
  }
}

async function checkCreatorOptions(host: Page) {
  // Everything the creator used to settle on that form is in the action bar beside READY, and stays there until it
  // readies up: its name, its head, its colour and which side of the room it is on.
  const bar = host.locator(".room-lobby-footer .online-host");
  for (const label of ["NAME", "AVATAR", "COLOUR"])
    assert.equal(
      await bar.getByRole("button", { name: label, exact: true }).isVisible(),
      true,
      `${label} is offered beside READY`,
    );
  assert.equal(
    await bar.locator("button.room-switch").textContent(),
    "SWAP TO SPECTATOR",
    "and the way to the watching list, which is where JOIN AS SPECTATOR went",
  );
}

async function checkLobbyControls(host: Page) {
  // Keep UI room creation coverage. Phaser Canvas in CI avoids six software-GL views competing for one runner; dedicated Phaser gates test the intended renderer.
  // The creator is seated by the room it just opened, with no screen in between — the same arrival an invited device
  // makes, under the name this browser remembers (`docs/design/room-is-the-join-screen.md`).
  await host.addInitScript(() =>
    localStorage.setItem("fuse-riders-player-name", "Host"),
  );
  const target = new URL(host.url());
  if (process.env.ROOM_RENDERER === "phaser-canvas")
    target.searchParams.set("renderer", "phaser-canvas");
  target.searchParams.set("benchmark", "1");
  await host.goto(target.href);
  await takeHostSeat(host, "Host", { autoSeat: true });
  const url = host.url().replace(/&benchmark=1/, "");
  await rosterHas(host, "Host");
  assert.equal(
    await host.locator(".online-join").isVisible(),
    false,
    "the creator's explicit Join action dismisses admission",
  );
  await checkCreatorOptions(host);
  return url;
}

async function chooseGuestAvatar(guest: Page) {
  // Head and colour are chosen in the room now, and only until this rider is ready. The head the host wears is
  // offered as theirs rather than as a choice, since no two riders share one (rules `fuse-p2p-48`) — the host took
  // the default fox, so the guest was seated in another head and cannot reach for that one.
  await guest.getByRole("button", { name: "AVATAR", exact: true }).click();
  const takenHead = guest.getByRole("button", { name: "Fox", exact: true });
  await takenHead.waitFor();
  assert.equal(
    await takenHead.isDisabled(),
    true,
    "a head another rider wears is shown as theirs, not offered",
  );
  assert.match(
    (await takenHead.getAttribute("title")) ?? "",
    /^Taken by /,
    "and says whose it is",
  );
  await guest.getByRole("button", { name: "Owl", exact: true }).click();
  await guest.getByRole("button", { name: "COLOUR", exact: true }).waitFor();
}

async function checkGuestAvatar(host: Page) {
  // The head the guest chose in the room reaches the host's screen, on the guest's own row. Scoped to that row: the
  // host wears the default fox itself now, so a page-wide search for one head would find the host's.
  await host
    .locator(".room-rider")
    .filter({ hasText: "Guest" })
    .locator(".avatar-portrait[data-avatar-id=owl]")
    .first()
    .waitFor();
}

async function joinGuest({
  browser,
  host,
  url,
  errors,
}: Pick<Room, "browser" | "host" | "url" | "errors">) {
  const b = await browser.newContext(phone);
  b.setDefaultTimeout(smokeTimeout(PAGE_TIMEOUT_MS));
  const guest = await b.newPage();
  watch(errors, guest, "guest");
  // A joiner is seated by the room itself, under the name this browser remembers, with no form in between
  // (`docs/design/room-is-the-join-screen.md`). It settles its head in the room afterwards instead.
  await recording(guest);
  await guest.addInitScript(() =>
    localStorage.setItem("fuse-riders-player-name", "Guest"),
  );
  await guest.goto(url + "&benchmark=1");
  await rosterHas(guest, "Guest");
  assert.equal(
    await guest.locator(".room-join").isVisible(),
    false,
    "a device the room can seat never sees the join card",
  );
  await chooseGuestAvatar(guest);
  await rosterHas(host, "Guest");
  await checkGuestAvatar(host);
  console.log("Guest roster confirmed");
  return guest;
}

// A browser carrying a guest identity under the old host key (previous builds saved every visitor there) must land on the joiner page with that identity kept, not on the host shell.
async function seedOldIdentity(
  c: BrowserContext,
  { code, stale }: { code: string; stale: string },
) {
  await c.addInitScript(
    ([code, stale]) => {
      if (!localStorage.getItem(`fuse-peer-${code}`))
        localStorage.setItem(`fuse-room-${code}`, stale);
    },
    [code, stale] as const,
  );
}

async function checkOldIdentity(browser: Browser, url: string) {
  const code = new URL(url).searchParams.get("room")!,
    stale = "ab".repeat(32);
  const c = await browser.newContext(phone);
  c.setDefaultTimeout(smokeTimeout(PAGE_TIMEOUT_MS));
  await seedOldIdentity(c, { code, stale });
  const page = await c.newPage();
  await page.goto(url);
  // It arrives as an ordinary joiner and seats itself; the migration is what this checks, not the screen.
  await page.locator(".fui-room-players:visible").waitFor();
  assert.deepEqual(
    await page.evaluate(
      (code) => [
        localStorage.getItem(`fuse-room-${code}`),
        localStorage.getItem(`fuse-peer-${code}`),
      ],
      code,
    ),
    [null, stale],
    "stale host key migrates to the peer identity",
  );
  await c.close();
  console.log("Stale host key migrated");
}

async function waitForVoters({
  host,
  guest,
  riders,
}: Pick<Room, "host" | "guest" | "riders">) {
  // Confirm the complete membership on every voter before submitting votes. A host-only roster check does not
  // establish that the last phone has applied the same lobby membership.
  for (const page of [host, guest, ...riders])
    for (const name of [
      "Host",
      "Guest",
      ...riders.map((_, index) => `Rider ${index + 2}`),
    ])
      await page
        .locator(".fui-room-players .fui-slot-occupant")
        .getByText(name, { exact: true })
        .waitFor({ state: "visible" });
}

async function seatRiders({
  browser,
  host,
  guest,
  url,
  errors,
}: Omit<Room, "riders" | "roundReports">) {
  // Six WebKit views overload a CI runner (the host's frame time triples); SMOKE_RIDERS trims the roster there.
  const riderCount = Number(process.env.SMOKE_RIDERS ?? 5);
  const riders: Page[] = [];
  for (let i = 2; i < riderCount; i++) {
    const context = await browser.newContext(phone);
    context.setDefaultTimeout(smokeTimeout(PAGE_TIMEOUT_MS));
    const page = await context.newPage();
    watch(errors, page, `rider ${i}`);
    await joinAs(page, { name: `Rider ${i}`, url });
    await rosterHas(host, `Rider ${i}`);
    riders.push(page);
  }
  console.log(`${riderCount} riders joined`);
  await waitForVoters({ host, guest, riders });
  return riders;
}

export async function openRoom(browser: Browser, site: string): Promise<Room> {
  const context = await browser.newContext({
    viewport: { width: 1000, height: 700 },
  });
  context.setDefaultTimeout(smokeTimeout(PAGE_TIMEOUT_MS));
  const host = await context.newPage();
  const roundReports: Array<{ round: number; length: number }> = [];
  host.on("request", (request) => {
    if (request.url().endsWith("/round-results") && request.method() === "POST")
      roundReports.push(request.postDataJSON().result);
  });
  const errors: string[] = [];
  watch(errors, host, "host");
  await recording(host);
  await host.goto(ridersPageUrl(site));
  await hostRoom(host);
  const url = await checkLobbyControls(host);
  const guest = await joinGuest({ browser, host, url, errors });
  await checkOldIdentity(browser, url);
  const riders = await seatRiders({ browser, host, guest, url, errors });
  return { browser, host, url, guest, riders, roundReports, errors };
}
