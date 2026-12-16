import assert from "node:assert/strict";
import type { Page } from "playwright";
import { openPlayOptions } from "../main-menu.js";
import { CLASSIC_LEVELS } from "../../../games/fusero/src/engine/classic/level.js";
import type { Preview, Sample } from "./inspect.js";
import {
  sample,
  weaponId,
  play,
  ticks,
  cameraSize,
  nativeScale,
  sourceTerrain,
  nativeKeys,
  configurationRoom,
} from "./inspect.js";
async function openSolo(host: Page, { base, checkpointCoverage }: Preview) {
  // Single player now prepares a loadout before an explicit start.
  await host.goto(new URL("fusero/?mute", base).href);
  await host.getByRole("button", { name: "How to play", exact: true }).click();
  assert.match(
    await host.locator("dialog[open]").innerText(),
    /rope|weapon|carve/i,
  );
  await host.keyboard.press("Escape");
  await openPlayOptions(host);
  const sharedChoice = host.getByRole("checkbox", {
    name: "Shared TV + phone controllers",
  });
  await sharedChoice.check();
  await checkpointCoverage(host);
  await host.reload();
  await openPlayOptions(host);
  assert.equal(
    await sharedChoice.isChecked(),
    true,
    "TV preference survives reload",
  );
  await sharedChoice.uncheck();
  await checkpointCoverage(host);
  await host.reload();
  await openPlayOptions(host);
  assert.equal(
    await sharedChoice.isChecked(),
    false,
    "individual play preference survives reload",
  );
  await openPlayOptions(host, "single");
  await host.locator('.liero-room[data-phase="lobby"]').waitFor();
}

async function checkSeats(host: Page) {
  const applePlatform = await host.evaluate(() =>
    /^(Mac|iPhone|iPad|iPod)/.test(navigator.platform),
  );
  await host.waitForFunction(
    `window.fusero?.keyboard().platform === "${applePlatform ? "mac" : "pc"}"`,
  );
  const firstWeapon = host.getByRole("combobox", {
    name: "Weapon slot 1",
    exact: true,
  });
  await firstWeapon.waitFor();
  await configurationRoom(host, true);
  const ownSlot = (await sample(host)).seats.find((seat) => !seat.bot)!.slot;
  await host
    .getByRole("button", { name: "Move here", exact: true })
    .first()
    .click();
  await host.waitForFunction(
    `window.fusero.state().seats.some(s=>!s.bot&&!s.watcher&&s.slot!==${ownSlot})`,
  );
  await host
    .locator(`.fui-room-open-slot[data-slot="${ownSlot}"]`)
    .getByRole("button", { name: "Move here", exact: true })
    .click();
  await host.waitForFunction(
    `window.fusero.state().seats.some(s=>!s.bot&&!s.watcher&&s.slot===${ownSlot})`,
  );
  const botCount = (await sample(host)).seats.filter((seat) => seat.bot).length;
  await host
    .getByRole("button", { name: "Remove bot", exact: true })
    .first()
    .click();
  await host.waitForFunction(
    `window.fusero.state().seats.filter(s=>s.bot).length===${botCount - 1}`,
  );
  await host
    .getByRole("button", { name: "Add AI", exact: true })
    .first()
    .click();
  await host.waitForFunction(
    `window.fusero.state().seats.filter(s=>s.bot).length===${botCount}`,
  );
  assert.equal((await sample(host)).stage, "lobby", "solo waits for START");
  return { applePlatform, firstWeapon, ownSlot };
}

async function configureTimedMatch(host: Page) {
  await host
    .getByRole("button", { name: "Match settings", exact: true })
    .click();
  await host
    .getByRole("combobox", { name: "Weapons", exact: true })
    .selectOption("all");
  const levelChoice = host.getByRole("combobox", {
    name: "Level",
    exact: true,
  });
  assert.equal(
    await levelChoice.inputValue(),
    "jail-break",
    "the larger source level is the default",
  );
  const alternateLevel = CLASSIC_LEVELS.find(
    (level) => level.id !== "jail-break",
  )!;
  await levelChoice.selectOption(alternateLevel.id);
  await host.waitForFunction(
    `window.fusero.state().settings.level===${JSON.stringify(alternateLevel.id)}`,
  );
  await levelChoice.selectOption("jail-break");
  await host.waitForFunction(
    "window.fusero.state().settings.level==='jail-break'",
  );
  const loading = host.getByRole("spinbutton", {
    name: "Loading time %",
    exact: true,
  });
  await loading.fill("90");
  await loading.press("Tab");
  await host.waitForFunction("window.fusero.state().settings.loadingTime===90");
  await loading.fill("100");
  await loading.press("Tab");
  await host.waitForFunction(
    "window.fusero.state().settings.loadingTime===100",
  );
  for (const [label, setting] of [
    ["Health and weapon bonuses", "bonuses"],
    ["Weapons can injure their owner", "selfInjure"],
  ]) {
    const checkbox = host.getByRole("checkbox", { name: label, exact: true });
    const original = await checkbox.isChecked();
    await checkbox.setChecked(!original);
    await host.waitForFunction(
      `window.fusero.state().settings.${setting}===${!original}`,
    );
    await checkbox.setChecked(original);
    await host.waitForFunction(
      `window.fusero.state().settings.${setting}===${original}`,
    );
  }
  await host.waitForFunction(
    "window.fusero.state().settings.restrictionPreset === 'all'",
  );
  await host
    .getByRole("spinbutton", { name: "Minutes (−1: unlimited)", exact: true })
    .fill("0.5");
  await host
    .getByRole("spinbutton", {
      name: "Kill limit (−1: unlimited)",
      exact: true,
    })
    .fill("-1");
  await host.keyboard.press("Tab");
  await host.waitForFunction(
    "window.fusero.state().settings.timeLimitMs === 30000 && window.fusero.state().settings.killLimit === -1",
  );
  await host.keyboard.press("Escape");
}

async function startMatch(
  host: Page,
  { firstWeapon, ownSlot }: Awaited<ReturnType<typeof checkSeats>>,
) {
  await firstWeapon.selectOption(String(weaponId("Rifle")));
  await host.waitForFunction(
    `Object.values(window.fusero.state().loadouts).some(ids=>ids[0]===${weaponId("Rifle")})`,
  );
  await host.getByRole("button", { name: "START MATCH", exact: true }).click();
  await play(host);
  const rightPad = host
    .locator(".liero-pad")
    .getByRole("button", { name: "RIGHT", exact: true });
  await rightPad.focus();
  await host.keyboard.down("Enter");
  await host.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.slot===${ownSlot}).input & 2`,
  );
  await host.keyboard.up("Enter");
  await host.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.slot===${ownSlot}).input===0`,
  );
  await host.locator(".liero-arena canvas").click();
  const solo = await sample(host);
  const bots = solo.seats.filter((seat) => seat.bot);
  assert.ok(bots.length, "solo starts with AI opponents");
  const arsenal = [
    "Super Shotgun",
    "Napalm",
    "Cannon",
    "Doomsday",
    "Chaingun",
  ].map(weaponId);
  for (const bot of bots)
    assert.deepEqual(
      solo.worms
        .find((worm) => worm.id === bot.id)!
        .slots.map((slot) => slot.weaponId),
      arsenal,
      "the real solo start uses the source 100lt bot arsenal",
    );
  sourceTerrain(solo);
  assert.equal(solo.level, "jail-break");
  await cameraSize(host, 427, 240);
  await nativeScale(host);
  await host.setViewportSize({ width: 393, height: 852 });
  await cameraSize(host, 160, 240);
  await nativeScale(host);
  await host.setViewportSize({ width: 1280, height: 720 });
  await cameraSize(host, 427, 240);
  return solo;
}

async function checkPause(host: Page, solo: Sample, applePlatform: boolean) {
  const soloWorm = solo.worms.find((worm) =>
    solo.seats.some((seat) => seat.id === worm.id && !seat.bot),
  );
  assert.ok(soloWorm);
  assert.equal(soloWorm.slots.length, 5);
  const keys = await nativeKeys(host);
  assert.equal(
    keys.mac,
    applePlatform,
    "the match keeps the platform's default controls from the lobby",
  );
  await host.keyboard.down(keys.fire);
  await host.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.id===${JSON.stringify(soloWorm.id)}).slots[0].reloading`,
  );
  await host.keyboard.up(keys.fire);
  await host.keyboard.press("Digit2", { delay: 60 });
  await host.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.id===${JSON.stringify(soloWorm.id)}).weapon===1`,
  );
  const paused = (await sample(host)).worms.find(
    (worm) => worm.id === soloWorm.id,
  )!.slots[0]!.charge;
  await ticks(host, 4);
  assert.equal(
    (await sample(host)).worms.find((worm) => worm.id === soloWorm.id)!
      .slots[0]!.charge,
    paused,
    "switching away pauses native reload",
  );
  await host.keyboard.press("KeyA", { delay: 60 });
  await host.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.id===${JSON.stringify(soloWorm.id)}).weapon===0`,
  );
  await host.keyboard.press("KeyS", { delay: 60 });
  await host.waitForFunction(
    `window.fusero.state().world.worms.find(w=>w.id===${JSON.stringify(soloWorm.id)}).weapon===1`,
  );
  console.log(
    "Solo preparation, source map, five weapons, firing and paused reload passed",
  );
  return keys;
}

async function checkRematch(host: Page) {
  // Exercise the actual public end-of-match UI after an ordinary 30-second
  // timed match. No debug hook writes or synthetic simulation clock advances.
  const completedMatch = await host.evaluate<string>(
    "window.fusero.state().matchId",
  );
  const results = host.getByRole("dialog", {
    name: "Match results",
    exact: true,
  });
  await results.waitFor({ state: "visible", timeout: 45_000 });
  assert.equal(
    await host.evaluate(() =>
      Boolean(document.activeElement?.closest(".fui-results")),
    ),
    true,
    "match completion moves keyboard focus into the shared results",
  );
  const completed = await sample(host);
  assert.equal(completed.stage, "over");
  assert.equal(completed.phase, "done");
  assert.ok(completed.elapsedMs >= 30_000 && completed.elapsedMs < 31_000);
  assert.equal(
    await results.locator(".fui-results-brand").innerText(),
    "FUSERO",
  );
  for (const name of ["KILLS", "DEATHS", "SCORE"])
    assert.equal(
      await results.getByRole("columnheader", { name, exact: true }).count(),
      1,
    );
  assert.equal(
    await results
      .getByRole("button", { name: "LOBBY", exact: true })
      .isVisible(),
    true,
  );
  await results.getByRole("button", { name: /^REMATCH\b/ }).click();
  await play(host);
  await host.waitForFunction(
    `window.fusero.state().matchId !== ${JSON.stringify(completedMatch)}`,
  );
  await results.waitFor({ state: "hidden" });
  assert.equal(
    await host.evaluate(() => document.activeElement?.tagName),
    "CANVAS",
    "rematch returns keyboard focus to the game",
  );
  console.log(
    "A real timed match shows shared results, standings and actions; REMATCH starts a new live match",
  );
}

export async function checkSolo(host: Page, preview: Preview) {
  await openSolo(host, preview);
  const seats = await checkSeats(host);
  await configureTimedMatch(host);
  const solo = await startMatch(host, seats);
  const keys = await checkPause(host, solo, seats.applePlatform);
  await checkRematch(host);
  return keys;
}
