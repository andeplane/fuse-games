import test from "node:test";
import assert from "node:assert/strict";
import type { EnemyKind } from "../src/engine/view.js";
import { VIEW_H, VIEW_W } from "../src/engine/view-kit.js";
import { textWidth } from "../src/render/font.js";
import {
  BOSS_BAR,
  CHARGE_BLINK,
  CHARGED,
  drawPots,
  HUD_COLORS as C,
  PANEL_W,
  POTS,
} from "../src/render/hud.js";
import { RecordingPen, fakeHud, hero, world, wrote } from "./hud-fixture.js";

test("pots: a row of the most a hero can hold, the held ones full, as each hero's view says", () => {
  const pen = new RecordingPen();
  drawPots(pen, 20, POTS.y, { held: 2, max: 4 });
  const bodies = pen.fills.filter((f) => f.w === 5 && f.h === 4);
  assert.deepEqual(
    bodies.map((f) => [f.x, f.style]),
    [0, 1, 2, 3].map((i) => [20 + i * POTS.step, i < 2 ? C.pot : C.potEmpty]),
  );
  assert.equal(pen.fills.filter((f) => f.style === C.potGlint).length, 2);
  const none = new RecordingPen();
  drawPots(none, 20, POTS.y, { held: 0, max: 0 });
  assert.equal(none.fills.length, 0);
  // The panels draw each hero's own: Rhea holding 5 of 6 in seat 1, Gorm none of 3 in seat 3.
  const panels = fakeHud().draw(
    world([
      hero(1, 1, { kind: "rhea", pots: 5, maxPots: 6 }),
      hero(2, 3, { kind: "gorm", pots: 0, maxPots: 3 }),
    ]),
  );
  const row = (seat: number) =>
    panels.fills
      .filter((f) => f.w === 5 && f.h === 4 && f.y === POTS.y + 1)
      .filter((f) => f.x >= seat * PANEL_W && f.x < (seat + 1) * PANEL_W)
      .map((f) => f.style);
  assert.deepEqual(row(1), [...Array(5).fill(C.pot), C.potEmpty]);
  assert.deepEqual(row(3), Array(3).fill(C.potEmpty));
  assert.deepEqual(row(0), []);
});

test("while a boss's wave is fought, its name and a bar of its health run under the strip", () => {
  const { draw } = fakeHud();
  const name = "OGRE TWINS",
    bx = BOSS_BAR.x + textWidth(name) + BOSS_BAR.gap,
    w = VIEW_W - BOSS_BAR.x - bx;
  const boss = (hp: number, kind: EnemyKind = "ogre") =>
    draw({ ...world([hero(1, 0)]), boss: { kind, hp, maxHp: 300 } });
  const lit = (pen: RecordingPen) =>
    pen.fills.filter((f) => f.style === C.boss).map((f) => [f.x, f.w, f.h]);
  assert.equal(wrote(draw(world([hero(1, 0)])), name, C.text), 0);
  const half = boss(150);
  assert.equal(wrote(half, name, C.text), 1);
  assert.deepEqual(lit(half), [[bx, Math.round(w / 2), BOSS_BAR.h]]);
  assert.deepEqual(
    lit(boss(1)),
    [[bx, 1, BOSS_BAR.h]],
    "never none while any is left",
  );
  assert.deepEqual(lit(boss(0)), []);
  for (const r of [...half.fills, ...half.blits])
    assert.ok(r.x >= 0 && r.x + r.w <= VIEW_W && r.y + r.h <= VIEW_H);
  // A boss of a kind from a newer build is the BOSS.
  const odd = boss(100, JSON.parse('"wyvern"') as EnemyKind);
  assert.equal(wrote(odd, "BOSS", C.text), 1);
});

test("the charge meter: while a hero charges, its pots glow up to the level chosen, the last of them blinking", () => {
  const row = (pen: RecordingPen, seat = 0) =>
    pen.fills
      .filter((f) => f.w === 5 && f.h === 4 && f.y === POTS.y + 1)
      .filter((f) => f.x >= seat * PANEL_W && f.x < (seat + 1) * PANEL_W)
      .map((f) => f.style);
  const { draw } = fakeHud();
  const charging = (charge: number, frame = 0) =>
    row(draw(world([hero(1, 0, { anim: "charge", pots: 3, charge })]), frame));
  assert.deepEqual(charging(0), Array(3).fill(C.pot).concat(C.potEmpty));
  assert.deepEqual(charging(2), [CHARGED.pot, CHARGED.pot, C.pot, C.potEmpty]);
  // The level just reached blinks: every other `CHARGE_BLINK` frames it shows as a pot only held.
  assert.deepEqual(charging(2, CHARGE_BLINK), [
    CHARGED.pot,
    C.pot,
    C.pot,
    C.potEmpty,
  ]);
  assert.deepEqual(charging(3, CHARGE_BLINK * 2), [
    ...Array(3).fill(CHARGED.pot),
    C.potEmpty,
  ]);
  // A charge past the pots held lights only those; one out of lives lights none.
  assert.deepEqual(charging(9), [...Array(3).fill(CHARGED.pot), C.potEmpty]);
  const gone = draw(
    world([hero(1, 0, { anim: "out", lives: 0, pots: 2, charge: 2 })]),
  );
  assert.ok(!row(gone).includes(CHARGED.pot));
  // Each glowing pot keeps its highlight and glint, in white-hot cyan.
  const pen = new RecordingPen();
  drawPots(pen, 20, POTS.y, { held: 4, max: 4, charged: 2 });
  assert.equal(pen.fills.filter((f) => f.style === CHARGED.glint).length, 2);
  assert.equal(pen.fills.filter((f) => f.style === C.potGlint).length, 2);
});
