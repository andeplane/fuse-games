import { GAMES } from "../service/history.js";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { TICK_MS } from "../packages/fuse-netcode/src/clock.js";
import { TICKS_PER_SECOND } from "../games/dice/src/game/rules.js";
import { STEPS_PER_SECOND as elastoHz } from "../games/elasto-fuse/src/engine/tuning.js";
import { TICK_RATE as driversHz } from "../games/fuse-drivers/src/game/sim/config.js";
import { TICK_HZ as ridersHz } from "../games/fuse-riders/src/engine/tuning.js";
import { STEPS_PER_SECOND as volleyHz } from "../games/fuse-volley/src/engine/tuning.js";
import { STEPS_PER_SECOND as ballHz } from "../games/fuseball/src/engine/tuning.js";
import { TICK_HZ as killerHz } from "../games/killer-fuse/src/engine/tuning.js";
import { STEPS_PER_SECOND as surgeHz } from "../games/fuse-surge/src/engine/tuning.js";

test("F-06 each rated game uses one second in its own tick units", () => {
  for (const [id, hz] of [
    ["dice", TICKS_PER_SECOND],
    ["elasto-fuse", elastoHz],
    ["fuse-drivers", driversHz],
    ["fuse-riders", ridersHz],
    ["fuse-volley", volleyHz],
    ["fuseball", ballHz],
    ["fusemania", 1000 / TICK_MS],
    ["killer-fuse", killerHz],
    ["fuse-surge", surgeHz],
  ] as const) {
    const registration = GAMES.find((game) => game.id === id);
    assert.ok(registration && "minRatedRoundTicks" in registration, id);
    assert.equal(
      registration.minRatedRoundTicks,
      Math.ceil(hz),
      registration.id,
    );
  }
});
