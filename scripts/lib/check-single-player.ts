import assert from "node:assert/strict";
import type { Page } from "playwright";

// These games used to navigate only after the player confirmed a choice.
const confirmSolo: Readonly<Record<string, string>> = {
  cyberfuse: "Deploy",
  "elasto-fuse": "PLAY SOLO",
  "fuse-bombers": "SOLO VS BOTS",
  fuseheads: "START GAME",
  "incredible-fuse": "Start puzzle",
};

/** Run from the real Play menu, with preview mute enabled. */
export async function checkSinglePlayer(page: Page, game: string) {
  const menu = page.locator(".fui-main-menu:visible");
  const scene = await menu.locator(".fui-attract").elementHandle();
  assert.ok(scene);
  const radio = page.locator(".fui-top-bar .fui-radio").first();
  const controls = (await radio.count()) ? await radio.elementHandle() : null;
  const origin = await page.evaluate(() => performance.timeOrigin);
  await menu.getByRole("button", { name: /^single player$/i }).click();
  await page.waitForFunction(() => {
    const root = document.querySelector<HTMLElement>(".fui-main-menu");
    return !root?.checkVisibility() || root.querySelector("dialog[open]");
  });
  const checkPlayback = async () => {
    assert.equal(
      await page.evaluate(() => performance.timeOrigin),
      origin,
      "Single player reloaded the page",
    );
    assert.ok(
      new URL(page.url()).searchParams.has("mute"),
      "lost preview mute",
    );
    if (controls)
      assert.ok(
        await controls.evaluate((node) => node.isConnected),
        "the radio was replaced",
      );
  };
  await checkPlayback();
  // A game that starts its round immediately should release the silent demo.
  // A picker or a waiting room must keep that same scene advancing.
  const setup = page
    .locator(".fui-main-menu:visible, .fui-room-layout:visible")
    .first();
  if (
    [
      "fuse-axe",
      "fuse-birds",
      "fuse-drivers",
      "fuse-particles",
      "fusero",
      "hook-havok",
      "killer-fuse",
    ].includes(game)
  )
    await page.locator(".fui-room-layout:not([inert])").waitFor();
  if (await setup.isVisible()) {
    assert.ok(
      await scene.evaluate(
        (node) => node.isConnected && node.checkVisibility(),
      ),
      "setup discarded the live scene",
    );
    const tick = await setup.getAttribute("data-attract-tick");
    await page.waitForFunction(
      ({ scene, tick }) =>
        scene.parentElement?.dataset.attractState === "running" &&
        scene.parentElement.dataset.attractTick !== tick,
      { scene, tick },
    );
  }
  const confirm = confirmSolo[game];
  if (confirm) {
    await page
      .getByRole("dialog", { name: "Single player", exact: true })
      .getByRole("button", { name: confirm, exact: true })
      .click();
    await menu.waitFor({ state: "hidden" });
    await checkPlayback();
  }
  if (game === "fuse-particles") {
    const opponents = page.locator(".fp-solo-setup fieldset");
    assert.equal(
      await opponents.locator("legend").textContent(),
      "AI opponents",
    );
    await opponents.getByRole("button", { name: "3", exact: true }).click();
    await page.locator('.fp-map-panel [data-shape="square"]').waitFor();
    await page.getByRole("button", { name: /^start match$/i }).click();
    await page.locator('.fuseParticles-room[data-phase="running"]').waitFor();
    await page.waitForFunction(
      () => !document.querySelector(".fui-attract canvas"),
    );
  }
}
