import type { Page } from "playwright";
import assert from "node:assert/strict";
import { openTopMenu } from "./top-menu.js";
import { data, audioReceived, type Capture } from "./voice-media.js";
export async function voice(page: Page) {
  // VOICE sits in the room bar, which the 844x390 display collapses behind ☰ MENU (top-menu.css).
  // Source-loaded pages can finish navigation before mounting the room header.
  await page.locator(".fui-top-bar").waitFor({ state: "visible" });
  await openTopMenu(page);
  await page.locator(".voice-toggle").click();
  await page.getByRole("region", { name: "Voice chat" }).waitFor();
}
export async function close(page: Page) {
  await page.getByRole("button", { name: "Back", exact: true }).click();
}
export async function checkConsent(host: Page, guest: Page) {
  await voice(guest);
  await guest.evaluate(() => {
    (Reflect.get(window, "__voiceTest") as Capture).deny = true;
  });
  await guest.getByRole("button", { name: "JOIN VOICE", exact: true }).click();
  await guest
    .getByRole("status")
    .filter({ hasText: "Microphone permission denied" })
    .waitFor();
  assert.equal((await data(guest)).tracks.length, 0);
  await guest.evaluate(() => {
    (Reflect.get(window, "__voiceTest") as Capture).deny = false;
  });
  await guest.getByRole("button", { name: "UNMUTE MIC", exact: true }).click();
  await guest.getByRole("button", { name: "MUTE MIC", exact: true }).waitFor();
  console.log("Guest microphone active");
  await audioReceived(host);
  await audioReceived(guest);
  await guest.waitForFunction(() =>
    [
      ...document.querySelectorAll<HTMLAudioElement>("audio[data-voice-peer]"),
    ].some((a) => !a.paused && !a.muted),
  );
  await guest.waitForFunction(
    () => !!document.querySelector('[data-voice="SPEAKING"]'),
  );
  console.log(
    "Bidirectional RTP audio, opt-in playback and speaking indicators confirmed",
  );
}

export async function checkPlayback(host: Page, guest: Page) {
  await guest.getByRole("button", { name: "MUTE MIC", exact: true }).click();
  assert.equal((await data(guest)).tracks.at(-1)?.enabled, false);
  await host.waitForFunction(() =>
    [
      ...document.querySelectorAll<HTMLAudioElement>("audio[data-voice-peer]"),
    ].every((a) => a.muted),
  );
  await guest.getByRole("button", { name: "DEAFEN", exact: true }).click();
  assert.equal(
    await guest
      .locator("audio[data-voice-peer]")
      .evaluateAll((elements) =>
        elements.every((a) => (a as HTMLAudioElement).muted),
      ),
    true,
  );
  await guest.getByRole("button", { name: "UNDEAFEN", exact: true }).click();
  assert.equal(
    (await data(guest)).tracks.at(-1)?.enabled,
    false,
    "undeafen preserves microphone mute",
  );
  await guest.getByRole("button", { name: "UNMUTE MIC", exact: true }).click();
  assert.equal((await data(guest)).tracks.at(-1)?.enabled, true);
  await guest
    .getByRole("button", { name: "Silence Host", exact: true })
    .click();
  assert.equal(
    await guest
      .locator("audio[data-voice-peer]")
      .evaluate((a) => (a as HTMLAudioElement).muted),
    true,
  );
  await guest
    .getByRole("button", { name: "Unsilence Host", exact: true })
    .click();
  await guest.getByRole("slider", { name: "Voice volume" }).fill("35");
  assert.equal(
    await guest
      .locator("audio[data-voice-peer]")
      .evaluate((a) => (a as HTMLAudioElement).volume),
    0.35,
  );
}

export async function switchMicrophone(guest: Page, peersBefore: number) {
  assert.ok(
    (await guest
      .getByRole("combobox", { name: "Microphone" })
      .locator("option")
      .count()) >= 2,
  );
  await guest
    .getByRole("combobox", { name: "Microphone" })
    .selectOption({ index: 1 });
  await guest.waitForFunction(
    () => (Reflect.get(window, "__voiceTest") as Capture).tracks.length === 2,
  );
  assert.equal((await data(guest)).tracks[0]!.state, "ended");
  await guest.getByRole("combobox", { name: "Microphone" }).selectOption("");
  await guest.waitForFunction(
    () => (Reflect.get(window, "__voiceTest") as Capture).tracks.length === 3,
  );
  // Enumeration runs asynchronously after capture too; wait for the selected default to remain through that render.
  await guest.waitForFunction(
    () =>
      document.querySelector<HTMLSelectElement>(".voice-settings select")
        ?.value === "" &&
      !document.querySelector<HTMLSelectElement>(".voice-settings select")
        ?.disabled,
  );
  assert.equal((await data(guest)).tracks[1]!.state, "ended");
  assert.equal(
    (await data(guest)).total,
    peersBefore,
    "mic changes do not rebuild gameplay links",
  );
  await close(guest);
  console.log(
    "Mute, deafen, participant silence, volume and microphone switching confirmed",
  );
}
