import assert from "node:assert/strict";
import { test } from "node:test";
import { BATTLE, stepBattle } from "../src/game/sim/battle.js";
import { NEUTRAL_INPUT } from "../src/game/sim/input.js";
import { SETTINGS, started } from "./fixtures/fuseDrivers.js";

test("a shield used on the blast tick takes effect before damage", () => {
  const race = started({ ...SETTINGS, mode: "battle" }).race!;
  const state = race.battle!;
  const target = race.trucks[1]!;
  const tick = 100;
  state.slots[1]!.held = "shield";
  state.bombs = [
    {
      owner: 0,
      x: target.motion.x,
      y: target.motion.y,
      detonateAt: tick,
      expiresAt: tick + BATTLE.flameTicks,
    },
  ];
  const input = [NEUTRAL_INPUT, NEUTRAL_INPUT];
  const hit = stepBattle(state, race.trucks.slice(), input, tick);
  assert.equal(hit.slots[1]?.hitUntil, tick + BATTLE.recoveryTicks);
  const shielded = stepBattle(state, race.trucks.slice(), input, tick, [
    false,
    true,
  ]);
  assert.equal(shielded.slots[1]?.shieldUntil, tick + BATTLE.shieldTicks);
  assert.equal(shielded.slots[1]?.hitUntil, 0);
});
