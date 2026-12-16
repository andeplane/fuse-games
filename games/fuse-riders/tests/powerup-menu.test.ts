import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { defaultRoomSettings } from "../src/engine/room-settings.js";
import { PICKUP_LABELS } from "../src/online/pickup-labels.js";
import { appendPowerups } from "../src/online/powerup-menu.js";
import { riderDom } from "./fixtures/rider-dom.js";

function openPowerups(t: TestContext) {
  riderDom(t);
  const body = document.createElement("div");
  const draft = defaultRoomSettings();
  const commits: (typeof draft.weights)[] = [];
  appendPowerups(body, draft, PICKUP_LABELS, () =>
    commits.push({ ...draft.weights }),
  )();
  function preset(name: string) {
    const buttons = Array.from(
      body.querySelectorAll<HTMLButtonElement>(".powerup-presets button"),
    );
    const button = buttons.find((b) => b.textContent === name);
    assert.ok(button);
    button.click();
  }
  function controls(name: string) {
    const row = body.querySelector(
      `[aria-label="${name} rarity"]`,
    )!.parentElement!;
    const input = row.querySelector("input")!;
    return {
      input,
      set(value: number) {
        input.value = String(value);
        input.dispatchEvent(new document.defaultView!.Event("input"));
      },
      percent: row.querySelector("span")!,
      normal: row.querySelector<HTMLButtonElement>('[data-rarity="normal"]')!,
      off: row.querySelector<HTMLButtonElement>('[data-rarity="off"]')!,
    };
  }
  return { commits, preset, controls };
}

test("a power-up preset publishes one complete distribution and updates every row", (t) => {
  const { commits, preset, controls } = openPowerups(t);
  const gun = controls("Gun"),
    shield = controls("Shield");
  preset("NO POWER-UPS");
  assert.equal(commits.length, 1);
  assert.ok(Object.values(commits[0]!).every((value) => value === 0));
  for (const row of [gun, shield]) {
    assert.equal(row.input.value, "0");
    assert.equal(row.percent.textContent, "0%");
    assert.equal(row.off.getAttribute("aria-pressed"), "true");
  }
  gun.normal.click();
  assert.equal(commits[1]!.gun, defaultRoomSettings().weights.gun);
  assert.equal(gun.normal.getAttribute("aria-pressed"), "true");
  assert.equal(gun.percent.textContent, "100.0%");
  assert.equal(shield.percent.textContent, "0.0%");
  preset("CLASSIC");
  assert.equal(commits.length, 3);
  assert.deepEqual(commits[2], defaultRoomSettings().weights);
});

test("numeric weights update both percentages immediately and publish only bounded integers", (t) => {
  const { commits, preset, controls } = openPowerups(t);
  const gun = controls("Gun"),
    shield = controls("Shield");
  preset("NO POWER-UPS");
  gun.set(2.6);
  shield.set(1);
  assert.equal(gun.percent.textContent, "75.0%");
  assert.equal(shield.percent.textContent, "25.0%");
  gun.set(11000);
  gun.set(-1);
  assert.deepEqual(
    commits.map((weights) => weights.gun),
    [0, 3, 3, 10000, 0],
  );
  assert.equal(gun.off.getAttribute("aria-pressed"), "true");
  assert.equal(shield.percent.textContent, "100.0%");
});
