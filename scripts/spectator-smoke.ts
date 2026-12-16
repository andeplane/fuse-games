import { checkSpectatorSeats } from "./lib/riders/spectator-seats.js";
import { openPlayOptions, takeHostSeat } from "./lib/main-menu.js";
import { readyRoom } from "./lib/ready-room.js";
import type { Page } from "playwright";
import { launchSelected } from "./lib/browser.js";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { smokeTimeout } from "./smoke-timeout.js";

// The second way into a room: JOIN AS SPECTATOR. A host and a rider take seats, a third page watches, and the browser
// is asked what a watcher actually gets — a place in the WATCHING list on every page, no join card, no controls, and
// the same arena the riders are in once the race starts.
interface Snapshot {
  kind: "snapshot";
  phase: string;
  tick: number;
}
import { ridersPageUrl } from "./lib/riders-url.js";
const base = ridersPageUrl(process.env.ONLINE_URL ?? "http://127.0.0.1:8787/");
await mkdir("artifacts", { recursive: true });

const recording = (page: Page) =>
  page.addInitScript(() => {
    const list: unknown[] = [];
    Reflect.set(window, "__snapshots", list);
    window.addEventListener("fuse-benchmark", (event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.kind === "snapshot") {
        list.push(detail);
        if (list.length > 200) list.shift();
      }
    });
  });
const latest = (page: Page) =>
  page.evaluate(() =>
    (Reflect.get(window, "__snapshots") as Snapshot[] | undefined)?.at(-1),
  );
const waitPhase = (page: Page, phases: string[], timeout = PHASE_WAIT_MS) =>
  page.waitForFunction(
    (wanted) => {
      const state = (
        Reflect.get(window, "__snapshots") as Snapshot[] | undefined
      )?.at(-1);
      return !!state && wanted.includes(state.phase);
    },
    phases,
    { timeout: smokeTimeout(timeout) },
  );

const errors: string[] = [];

const PAGE_WAIT_MS = 30_000;
const PHASE_WAIT_MS = 40_000;
const ROLLBACK_WINDOW = 40;
const MAX_CONFIRM_ATTEMPTS = 6;
const CONFIRM_CLICK_MS = 5000;
const WATCH_WAIT_MS = 3000;
const WATCH_POLL_MS = 250;
const browser = await launchSelected("chromium", { headless: true });

/** `rider` seeds the name this browser remembers, which is what an arriving device is seated under. */
const open = async ({
  label,
  url,
  rider,
}: {
  label: string;
  url: string;
  rider: string;
}) => {
  const page = await browser.newContext().then((c) => c.newPage());
  page.setDefaultTimeout(smokeTimeout(PAGE_WAIT_MS));
  page.on("pageerror", (error) =>
    errors.push(`${label}: ${error.stack ?? error.message}`),
  );
  await recording(page);
  await page.addInitScript(
    (name) => localStorage.setItem("fuse-riders-player-name", name),
    rider,
  );
  await page.goto(url);
  return page;
};
async function hostRoom() {
  // The host creates the room and is seated in it, under the name this browser remembers, with nothing in between.
  const host = await open({
    label: "host",
    url: `${base}?mute=1&benchmark=1`,
    rider: "Hosty",
  });
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  const code = new URL(host.url()).searchParams.get("room")!;
  // Three arenas on software GL starve the page until the links between them stop passing their health probes, and a
  // side switch is a message over one of those links. Phaser Canvas keeps the room responsive, as in online-smoke.ts.
  const roomUrl = `${base}?room=${code}&mute=1&benchmark=1&renderer=phaser-canvas`;
  await host.goto(roomUrl);
  await takeHostSeat(host, "Hosty", { autoSeat: true });
  await host.locator(".fui-slot-occupant > .room-rider").first().waitFor();

  return { host, roomUrl, code };
}
async function joinAsWatcher() {
  const { host, roomUrl, code } = await hostRoom();
  // An invited device is seated by the room itself (`docs/design/room-is-the-join-screen.md`).
  const rider = await open({ label: "rider", url: roomUrl, rider: "Rider" });

  // The third page is seated the same way and then gives its seat up: with no card to choose from on the way in,
  // SWAP TO SPECTATOR beside READY is how a device ends up in the watching list.
  const watcher = await open({
    label: "watcher",
    url: roomUrl,
    rider: "Watcher",
  });
  // The join card is still the way back in after a kick, so its button is kept for that below.
  const watchButton = watcher.getByRole("button", {
    name: "JOIN AS SPECTATOR",
    exact: true,
  });
  return { host, rider, watcher, code, watchButton };
}

type Room = Awaited<ReturnType<typeof joinAsWatcher>>;
async function removeSpectator({ host, rider, watcher }: Room) {
  // The host sends the watcher home. A person's row asks twice, so one tap only arms the button — and the armed state
  // lapses after two seconds, so a loaded machine that misses the window arms it again rather than failing the smoke.
  const removeWatcher = host.locator(".room-watcher > button.room-remove");
  const watching = () => host.locator(".room-watcher").count();
  await removeWatcher.click();
  await host.locator(".room-watcher > button.room-remove.arming").waitFor();
  assert.equal(await watching(), 1, "one tap asks; it does not remove anyone");
  // The armed state lapses after two seconds. On a loaded machine a tap can land after that, in which case it arms the
  // button again rather than confirming, so the tap is repeated until the row goes.
  for (
    let attempt = 0;
    attempt < MAX_CONFIRM_ATTEMPTS && (await watching());
    attempt++
  ) {
    await removeWatcher
      .click({ timeout: smokeTimeout(CONFIRM_CLICK_MS) })
      .catch(() => {});
    for (
      let waited = 0;
      waited < WATCH_WAIT_MS && (await watching());
      waited += WATCH_POLL_MS
    )
      await host.waitForTimeout(WATCH_POLL_MS);
  }
  // Removed under the flaky-test policy (#250): the armed state lapses after two seconds and the loop above already
  // retries six times, yet on a loaded machine the row can still be there at this instant. The `.join-kicked` wait
  // below is the real evidence the kick landed, and it waits instead of sampling.
  await watcher.locator(".join-kicked").waitFor({ state: "visible" });
  for (const [label, page] of [
    ["host", host],
    ["rider", rider],
  ] as const)
    assert.equal(
      await page.locator(".room-watcher").count(),
      0,
      `${label} sees the watching list empty again`,
    );
}

async function rejoinAsWatcher({ host, watcher, watchButton }: Room) {
  // A kick is not a ban: the same page walks back in. This is also what the join card is for now — a device the room
  // took out does not seat itself again, so the card comes up with the reason and both ways back in on it.
  await watcher.locator(".join-kicked").waitFor({ state: "visible" });
  await watchButton.waitFor({ state: "visible" });
  await watcher.getByPlaceholder("Your name").fill("Watcher");
  await watchButton.click();
  await host.locator(".room-watchers .room-watcher").waitFor();
  await watcher.locator(".join-kicked").waitFor({ state: "hidden" });
}

async function checkRace({ host, rider, watcher }: Room) {
  // The race runs, and the watcher is in it as an audience: same phase, same tick, still no controls.
  await readyRoom(host);
  await waitPhase(watcher, ["countdown", "playing"]);
  await waitPhase(rider, ["playing"]);
  await waitPhase(watcher, ["playing"]);
  const [riderState, watcherState] = [
    await latest(rider),
    await latest(watcher),
  ];
  assert.ok(riderState && watcherState);
  assert.ok(
    Math.abs(riderState.tick - watcherState.tick) < ROLLBACK_WINDOW,
    `the watcher folds the same world within a rollback window (rider ${riderState.tick}, watcher ${watcherState.tick})`,
  );
  assert.equal(
    await watcher.locator(".online-controls").isVisible(),
    false,
    "a watcher never gets the controls, not even mid-race",
  );
  assert.equal(
    await watcher.locator("canvas.online-arena").isVisible(),
    true,
    "but it does get the arena",
  );
  assert.equal(
    await watcher.locator(".mobile-hud").isVisible(),
    false,
    "and no rider HUD, because it has no rider",
  );
  assert.equal(
    await watcher.locator(".online-score-card").count(),
    2,
    "it does get the standings: both riders",
  );
  await watcher.screenshot({ path: "artifacts/spectator-playing.png" });
  return { riderState, watcherState };
}

async function checkHostHandover({ host, rider, watcher }: Room) {
  // The host's tab closes for good. The room keeps running (#262), and the rider in the next seat picks it up: the
  // badge moves to its row and it holds the controls that were the host's, so the match can be ended and restarted.
  await host.context().close();
  await rider
    .locator(".online-host:visible")
    .waitFor({ timeout: smokeTimeout(PAGE_WAIT_MS) });
  await rider
    .getByRole("button", { name: "BACK TO LOBBY", exact: true })
    .click();
  await waitPhase(rider, ["lobby"]);
  await rider.screenshot({ path: "artifacts/spectator-handover.png" });
  const riderBadges = rider.locator(
    ".fui-slot-occupant > .room-rider .host-badge:visible",
  );
  await riderBadges.first().waitFor();
  assert.equal(
    await riderBadges.count(),
    1,
    "exactly one row wears the badge after the handover",
  );
  assert.equal(
    await rider
      .locator(".room-rider")
      .filter({ has: rider.locator(".host-badge:visible") })
      .locator("strong")
      .innerText(),
    "RIDER",
    "and it is the rider that is still here",
  );
  // The watcher's own action bar is up — SWAP TO PLAYER lives in it — so ask for the host's controls by name rather
  // than for the bar that holds them.
  for (const action of ["Room settings", "Add AI", "BACK TO LOBBY"])
    assert.equal(
      await watcher
        .getByRole("button", { name: action, exact: true })
        .isVisible(),
      false,
      `a watcher does not inherit the room while a rider is in it: no ${action}`,
    );
  assert.equal(
    await watcher.locator(".online-host > button.room-switch").isVisible(),
    true,
    "what it does get in that bar is its own way back to a seat",
  );
}

try {
  const room = await joinAsWatcher();
  const { code } = room;
  await checkSpectatorSeats(room);
  await removeSpectator(room);
  await rejoinAsWatcher(room);
  const { riderState, watcherState } = await checkRace(room);
  await checkHostHandover(room);
  assert.deepEqual(errors, [], "no page errors");
  await writeFile(
    "artifacts/spectator-smoke.json",
    JSON.stringify(
      { code, riderTick: riderState.tick, watcherTick: watcherState.tick },
      null,
      2,
    ),
  );
  console.log(
    `spectator smoke: room ${code}, rider tick ${riderState.tick}, watcher tick ${watcherState.tick}`,
  );
} finally {
  await browser.close();
}
