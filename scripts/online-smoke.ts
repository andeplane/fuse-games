import { readyRoom } from "./lib/ready-room.js";
import type { Page } from "playwright";
import { launchSelected } from "./lib/browser.js";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { smokeTimeout } from "./smoke-timeout.js";
import { openTopMenu } from "./lib/top-menu.js";
import { openRoom } from "./lib/riders/online-lobby.js";
import {
  type Room,
  type Snapshot,
  latest,
  waitPhase,
  waitRound,
  ROUND_TIMEOUT_MS,
} from "./lib/riders/online-session.js";
import { checkRecovery } from "./lib/riders/online-recovery.js";
import { checkSharedTV } from "./lib/riders/online-tv.js";
// Online gate: create, joins through the join card, start, three rounds on the shared log, rematch dismisses every recap, guest and creator refresh
// mid-round, settings and the phone lobby, a lobby reload that re-confirms the seat, an AI rider, and shared-TV mode
// with controller phones steering riders the TV simulates — in Chromium and WebKit.
const site = process.env.ONLINE_URL ?? "http://localhost:8787/";
await mkdir("artifacts", { recursive: true });
const browser = await launchSelected("chromium", {
  headless: true,
  args: ["--mute-audio"],
});
async function startRace({ host, guest }: Room) {
  await readyRoom(host);
  await guest.waitForFunction(() =>
    document.querySelector(".online-notice")?.textContent?.includes("READY"),
  );
  await guest.locator(".mobile-play").waitFor({ state: "visible" });
  if (process.env.ROOM_RENDERER === "phaser-canvas")
    await host
      .locator('.online-arena[data-renderer="phaser-canvas"]')
      .waitFor();
  await host.screenshot({ path: "artifacts/online-host.png" });
  await guest.screenshot({ path: "artifacts/online-phone.png" });
  assert.equal(
    await guest
      .getByRole("button", { name: "Room settings", exact: true })
      .isVisible(),
    false,
  );
}

// #68 flattened every visual style to one thin rim in both renderers, so the two modes became
// indistinguishable and the room had no way to switch. Both must stay reachable and distinct.
async function checkVisualStyles(host: Page) {
  await openTopMenu(host);
  await host
    .getByRole("button", { name: "Player options", exact: true })
    .click();
  const styles = host.getByRole("button", { name: /^Visual style: / });
  assert.equal(
    await styles.count(),
    2,
    "both visual styles are offered under SETTINGS",
  );
  const applied = () =>
    host.evaluate(() => document.documentElement.dataset.theme);
  const themeBefore = await applied();
  assert.ok(themeBefore, "the room applies a visual style");
  const current = styles.and(host.locator('[aria-pressed="true"]')),
    other = styles.and(host.locator('[aria-pressed="false"]'));
  const before = await current.getAttribute("aria-label"),
    after = await other.getAttribute("aria-label");
  await other.click();
  await host.waitForFunction(
    (id) => document.documentElement.dataset.theme !== id,
    themeBefore,
  );
  assert.equal(
    await current.getAttribute("aria-label"),
    after,
    "the pressed option follows the style now showing",
  );
  await other.click();
  await host.waitForFunction(
    (id) => document.documentElement.dataset.theme === id,
    themeBefore,
  );
  assert.equal(
    await current.getAttribute("aria-label"),
    before,
    "switching back restores the first style",
  );
  await host.getByRole("button", { name: "Back", exact: true }).click();
  await host.keyboard.press("Escape");
  console.log(
    `Visual style switched and switched back (${before} -> ${after})`,
  );
}

async function checkThreeRounds({ host, guest, roundReports }: Room) {
  // Idle riders drive into the walls, so rounds end on their own: three rounds of the same match on every device.
  await waitPhase(host, ["playing"]);
  await waitRound(host, 3);
  await waitRound(guest, 3);
  const hostRound = await latest(host),
    guestRound = await latest(guest);
  assert.ok(
    hostRound && guestRound && hostRound.matchId === guestRound.matchId,
    "one match on every device",
  );
  assert.ok(
    roundReports.some((r) => r.round === 1 && r.length === 1),
    "round one reported before the full game recap",
  );
  assert.ok(
    roundReports.some((r) => r.round === 2 && r.length === 1),
    "round two reported independently",
  );
  console.log(
    "Three rounds played on the shared log; completed rounds reported independently",
  );
  return hostRound;
}

async function checkRematch(
  { host, guest, riders }: Room,
  hostRound: Snapshot,
) {
  // Every rider readies in the results; starting closes the report on every device.
  await waitPhase(host, ["matchOver"], ROUND_TIMEOUT_MS);
  const matchPages = [host, guest, ...riders];
  await Promise.all(
    matchPages.map((page) =>
      page
        .getByRole("dialog", { name: "Match results", exact: true })
        .waitFor(),
    ),
  );
  await readyRoom(host);
  for (const page of matchPages) {
    await waitPhase(page, ["countdown", "playing"]);
    await page.locator("dialog.game-dialog[open]").waitFor({ state: "hidden" });
    assert.notEqual((await latest(page))!.matchId, hostRound.matchId);
  }
  console.log("Rematch dismissed the results on every device");
}

async function vacateSeat({ host, guest, riders }: Room) {
  // One rider leaves so an AI rider can take the seat; a match with a bot runs on every replica alike.
  const leaver = riders.pop();
  if (leaver) {
    const name = `Rider ${riders.length + 2}`;
    for (const page of [host, guest, ...riders])
      await page
        .locator(".fui-room-players .fui-slot-occupant")
        .getByText(name, { exact: true })
        .waitFor({ state: "visible" });
    await leaver.context().close();
    for (const page of [host, guest, ...riders])
      await page
        .locator(".fui-room-players .fui-slot-occupant")
        .getByText(name, { exact: true })
        .waitFor({ state: "hidden", timeout: smokeTimeout(20000) });
  }
}

async function checkBotReplacement({ host, guest, riders }: Room) {
  await host
    .getByRole("button", { name: /^Add AI$/i, exact: true })
    .first()
    .click();
  await host.getByRole("button", { name: /Remove AI/ }).waitFor();
  assert.match(
    (await host
      .getByRole("button", { name: /Remove AI/ })
      .getAttribute("aria-label"))!,
    /^Remove AI \w+$/,
    "AI roster names omit difficulty",
  );
  const botName = (await host
    .getByRole("button", { name: /Remove AI/ })
    .getAttribute("aria-label"))!.slice("Remove ".length);
  // Membership changes invalidate readiness. Every voter must see the replacement before anyone votes, rather
  // than racing a late departure/join entry which correctly clears an earlier vote.
  for (const page of [host, guest, ...riders])
    await page
      .locator(".fui-room-players .fui-slot-occupant")
      .getByText(botName, { exact: true })
      .waitFor({ state: "visible" });
  await readyRoom(host);
  await waitPhase(host, ["countdown", "playing"]);
  await waitPhase(guest, ["countdown", "playing"]);
  await waitRound(host, 2, 60000);
  const withBot = await latest(guest);
  assert.ok(
    withBot!.players.some((player) => player.id.startsWith("bot:")),
    "the AI rider is in the guest world",
  );
  console.log("AI rider round confirmed");
}

async function reportDiagnostics() {
  for (const [index, context] of browser.contexts().entries())
    for (const page of context.pages()) {
      console.error(
        `ROOM DIAGNOSTIC ${index}`,
        await page
          .evaluate(() => {
            const canvas =
              document.querySelector<HTMLCanvasElement>(".online-arena");
            const start = [...document.querySelectorAll("button")].find(
              (button) => button.textContent === "Room settings",
            );
            const startBox = start?.getBoundingClientRect();
            let savedMode: unknown;
            try {
              savedMode = JSON.parse(
                localStorage.getItem("fuse-riders-room-settings-v2") ?? "{}",
              ).mode;
            } catch {
              // Failure diagnostics only: unreadable saved settings are reported as an undefined mode.
            }
            return {
              body: document.body.innerText,
              viewport: { width: innerWidth, height: innerHeight },
              startButton: startBox
                ? {
                    bounds: startBox.toJSON(),
                    disabled: start?.disabled,
                    centerTarget: document.elementFromPoint(
                      startBox.x + startBox.width / 2,
                      startBox.y + startBox.height / 2,
                    )?.outerHTML,
                  }
                : undefined,
              metrics:
                document.querySelector<HTMLElement>("#app")?.dataset.metrics,
              linkDiagnostics:
                document.querySelector<HTMLElement>("#app")?.dataset
                  .linkDiagnostics,
              canvas: {
                hidden: canvas?.hidden,
                parentClass: canvas?.parentElement?.className,
                renderer: canvas?.dataset.renderer,
              },
              savedMode,
              latest: (
                Reflect.get(window, "__snapshots") as unknown[] | undefined
              )?.at(-1),
            };
          })
          .catch(() => "<page closed>"),
      );
    }
}

try {
  const room = await openRoom(browser, site);
  await startRace(room);
  await checkVisualStyles(room.host);
  const first = await checkThreeRounds(room);
  await checkRematch(room, first);
  await checkRecovery(room);
  await vacateSeat(room);
  await checkBotReplacement(room);
  await checkSharedTV(room);
  assert.deepEqual(room.errors, []);
  console.log(
    "Online smoke passed: room creation, joins, start, three rounds, rematch dismisses every recap, guest and creator refresh mid-round, settings, phone lobby, lobby reloads, AI rider, shared TV with controller phones.",
  );
} catch (error) {
  await reportDiagnostics();
  throw error;
} finally {
  await browser.close();
}
