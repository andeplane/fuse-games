import { openPlayOptions, takeHostSeat } from "./lib/main-menu.js";
import type { Page } from "playwright";
import { readyRoom } from "./lib/ready-room.js";
import { launchBrowser } from "./lib/browser.js";
import assert from "node:assert/strict";
import { smokeTimeout } from "./smoke-timeout.js";
import { openTopMenu } from "./lib/top-menu.js";
import { mkdir } from "node:fs/promises";
import { HASH_LAG, type RuntimeMetrics } from "fuse-netcode";
import { ridersPageUrl } from "./lib/riders-url.js";
import {
  data,
  audioReceived,
  type Capture,
  instrument,
} from "./lib/voice-media.js";
import {
  checkConsent,
  checkPlayback,
  close,
  switchMicrophone,
  voice,
} from "./lib/voice-settings.js";

// Chromium's synthetic microphone exercises real RTP. The harness observes peer connections and capture tracks,
// and deliberately closes one link for recovery; it does not fake audio delivery, SDP, or gameplay.
// This is browser emulation, not physical-phone, Bluetooth, acoustic echo or Safari qualification.
const browser = await launchBrowser("chromium", {
  headless: true,
  args: [
    "--mute-audio",
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
  ],
});
const base = ridersPageUrl(process.env.ONLINE_URL ?? "http://localhost:8787/");
const errors: string[] = [];
/** An invited device seats itself on arrival, under the name this browser remembers. */
async function join(page: Page, { name, url }: { name: string; url: string }) {
  await page.addInitScript(
    (rider) => localStorage.setItem("fuse-riders-player-name", rider),
    name,
  );
  await page.goto(url);
}
async function hostRoom() {
  const a = await browser.newContext({
    permissions: ["microphone"],
    viewport: { width: 1280, height: 800 },
  });
  const host = await a.newPage();
  await instrument(host, errors);
  // The room is the join screen for its creator too: it is seated on arrival, under the remembered name.
  await host.addInitScript(() =>
    localStorage.setItem("fuse-riders-player-name", "Host"),
  );
  await host.goto(base);
  console.log("Home loaded");
  await openPlayOptions(host);
  await host.getByRole("button", { name: "Host room", exact: true }).click();
  await host.waitForURL(/room=/);
  await takeHostSeat(host, "Host", { autoSeat: true });
  console.log("Room created");
  const url = `${host.url()}&renderer=phaser-canvas`;
  await host.locator(".fui-slot-occupant > .room-rider").first().waitFor();
  assert.equal((await data(host)).requests, 0, "joining a room never captures");
  await voice(host);
  await host.getByRole("button", { name: "JOIN VOICE", exact: true }).click();
  await host
    .getByRole("button", { name: "MUTE MIC", exact: true })
    .waitFor()
    .catch(async (error) => {
      console.log(
        await host.locator(".voice-settings").textContent(),
        await data(host),
      );
      throw error;
    });
  await close(host);
  console.log("Host microphone active");
  return { host, url };
}

async function joinRoom(host: Page, url: string) {
  const b = await browser.newContext({
    permissions: ["microphone"],
    viewport: { width: 1280, height: 800 },
  });
  const guest = await b.newPage();
  await instrument(guest, errors);
  await join(guest, { name: "Guest", url });
  await host
    .locator(".fui-room-players")
    .getByText("Guest", { exact: true })
    .waitFor();
  assert.equal((await data(guest)).requests, 0);
  await guest.waitForFunction(() =>
    [
      ...document.querySelectorAll<HTMLAudioElement>("audio[data-voice-peer]"),
    ].some((a) => a.srcObject),
  );
  assert.equal(
    await guest
      .locator("audio[data-voice-peer]")
      .evaluateAll((elements) =>
        elements.every(
          (a) =>
            (a as HTMLAudioElement).muted && (a as HTMLAudioElement).paused,
        ),
      ),
    true,
    "remote playback is off before joining voice",
  );
  return guest;
}

async function listenFromDisplay(url: string) {
  // Third device is a shared display and must never request a microphone just to listen.
  const c = await browser.newContext({
    viewport: { width: 844, height: 390 },
    isMobile: true,
    hasTouch: true,
  });
  const display = await c.newPage();
  await instrument(display, errors);
  await display.goto(`${url}&display=1`);
  await voice(display);
  await display
    .getByRole("button", { name: "LISTEN ONLY", exact: true })
    .click();
  await audioReceived(display, 2);
  await display.waitForFunction(() => {
    const elements = [
      ...document.querySelectorAll<HTMLAudioElement>("audio[data-voice-peer]"),
    ];
    return (
      elements.length === 2 &&
      elements.every((audio) => !audio.paused && !audio.muted)
    );
  });
  assert.equal((await data(display)).requests, 0);
  await mkdir("artifacts", { recursive: true });
  await display.screenshot({ path: "artifacts/voice-chat-phone.png" });
  assert.equal(
    await display
      .locator(".voice-settings")
      .evaluate((e) => e.scrollWidth <= e.clientWidth),
    true,
    "phone voice panel fits horizontally",
  );
  console.log("Listen-only display receives both riders without capture");
  return display;
}

async function replaceLink(host: Page, guest: Page) {
  // Lose a real link; the existing transport's bounded recovery recreates it with voice still attached.
  await voice(guest);
  await guest
    .getByRole("button", { name: "Silence Host", exact: true })
    .click();
  await close(guest);
  const beforeRecovery = (await data(guest)).total;
  const hostPeerId = await guest
    .locator(".voice-participants>div")
    .filter({ hasText: "Host ·" })
    .getAttribute("data-peer");
  assert.ok(hostPeerId);
  const guestPeerId = await host
    .locator(".voice-participants>div")
    .filter({ hasText: "Guest ·" })
    .getAttribute("data-peer");
  assert.ok(guestPeerId);
  await guest.evaluate((id) => {
    const audio = [
      ...document.querySelectorAll<HTMLAudioElement>("audio[data-voice-peer]"),
    ].find((a) => a.dataset.voicePeer === id)!;
    const track = (audio.srcObject as MediaStream).getAudioTracks()[0];
    (Reflect.get(window, "__voiceTest") as Capture).pcs
      .find((pc) => pc.getReceivers().some((r) => r.track === track))!
      .close();
  }, hostPeerId);
  await guest.waitForFunction(
    (previous) =>
      (Reflect.get(window, "__voiceTest") as Capture).pcs.length > previous,
    beforeRecovery,
    { timeout: smokeTimeout(30000) },
  );
  await audioReceived(guest, 1, hostPeerId);
  await audioReceived(host, 1, guestPeerId);
  assert.equal((await data(guest)).tracks.at(-1)?.enabled, true);
  console.log("Voice restored after peer-link replacement");
  return hostPeerId;
}

async function checkRecoveredVoice(guest: Page, hostPeerId: string) {
  await voice(guest);
  await guest
    .getByRole("button", { name: "Unsilence Host", exact: true })
    .waitFor();
  assert.equal(
    await guest
      .locator("audio[data-voice-peer]")
      .evaluateAll(
        (elements, id) =>
          (
            elements.find(
              (a) => (a as HTMLAudioElement).dataset.voicePeer === id,
            ) as HTMLAudioElement
          )?.muted,
        hostPeerId,
      ),
    true,
    "silence survives link recovery",
  );
  await guest.getByRole("button", { name: "LEAVE VOICE", exact: true }).click();
  assert.equal(
    (await data(guest)).tracks.every((t) => t.state === "ended"),
    true,
  );
  await guest.getByRole("button", { name: "LISTEN ONLY", exact: true }).click();
  assert.equal((await data(guest)).requests, 4);
  await close(guest);
}

async function waitForAgreement(guest: Page, hostPeerId: string) {
  // RTP can resume while the gameplay world is still being repaired. A READY vote during that repair can be
  // cleared by the returning rider's PRESENCE or snapshot. Wait for confirmed post-recovery agreement first.
  const recoveryTick = await guest
    .locator(".online-app")
    .evaluate(
      (app: HTMLElement) =>
        (JSON.parse(app.dataset.metrics!) as RuntimeMetrics).tick,
    );
  await guest.waitForFunction(
    (barrier) => {
      const raw =
        document.querySelector<HTMLElement>(".online-app")?.dataset.metrics;
      if (!raw) return false;
      const metrics = JSON.parse(raw) as RuntimeMetrics;
      const eligible =
        metrics.tick > barrier.afterTick &&
        (metrics.streams[barrier.authority]?.through ?? 0) >
          barrier.afterTick &&
        metrics.settled &&
        !metrics.snapshotRequest &&
        Object.values(metrics.streams).every((stream) => !stream.gap);
      // Hashes lag the simulation. Once the world and authority stream have crossed the recovery tick plus
      // that lag, require another comparison with no new mismatch. An observed resync resets this observation.
      const matched =
        eligible &&
        barrier.checks >= 0 &&
        metrics.hashChecks > barrier.checks &&
        metrics.mismatches === barrier.mismatches;
      barrier.checks = eligible ? metrics.hashChecks : -1;
      barrier.mismatches = metrics.mismatches;
      return matched;
    },
    {
      afterTick: recoveryTick + HASH_LAG,
      authority: hostPeerId,
      checks: -1,
      mismatches: -1,
    },
    { timeout: smokeTimeout(30000) },
  );
}

async function playRound(host: Page, guest: Page) {
  await readyRoom(host);
  await host.locator(".online-round").waitFor({ state: "visible" });
  await guest.locator(".online-round").waitFor({ state: "visible" });
  await guest.locator(".online-arena").waitFor({ state: "visible" });
  await mkdir("artifacts", { recursive: true });
  await voice(host);
  await host.screenshot({ path: "artifacts/voice-chat.png" });
  await close(host);
}

async function checkCleanup(host: Page, guest: Page, display: Page) {
  // Refresh is a new consent boundary: no saved preference automatically reopens capture.
  await guest.reload();
  await guest.locator(".voice-toggle").waitFor({ state: "attached" }); // it is in the Game menu, shut until asked for
  assert.equal((await data(guest)).requests, 0);
  await voice(guest);
  await guest.getByRole("button", { name: "JOIN VOICE", exact: true }).click();
  await guest.getByRole("button", { name: "MUTE MIC", exact: true }).waitFor();
  await openTopMenu(host);
  await host.getByRole("button", { name: "ROOM", exact: true }).click();
  await host.getByRole("button", { name: "END ROOM", exact: true }).click();
  await host.waitForURL((url) => !url.searchParams.has("room"));
  await display.waitForFunction(() =>
    (Reflect.get(window, "__voiceTest") as Capture).pcs.every(
      (p) => p.connectionState === "closed",
    ),
  );
  assert.equal(await display.locator("audio[data-voice-peer]").count(), 0);
  await guest.waitForFunction(() =>
    (Reflect.get(window, "__voiceTest") as Capture).tracks.every(
      (t) => t.readyState === "ended",
    ),
  );
  assert.equal(await guest.locator("audio[data-voice-peer]").count(), 0);
}

try {
  const { host, url } = await hostRoom();
  const guest = await joinRoom(host, url);
  await checkConsent(host, guest);
  const peersBefore = (await data(guest)).total;
  await checkPlayback(host, guest);
  await switchMicrophone(guest, peersBefore);
  const display = await listenFromDisplay(url);
  const hostPeerId = await replaceLink(host, guest);
  await checkRecoveredVoice(guest, hostPeerId);
  await waitForAgreement(guest, hostPeerId);
  await playRound(host, guest);
  await checkCleanup(host, guest, display);
  assert.deepEqual(errors, []);
  console.log(
    "Leave, gameplay, refresh consent and terminal cleanup confirmed",
  );
} finally {
  await browser.close();
}
