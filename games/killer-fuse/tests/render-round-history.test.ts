import test from "node:test";
import assert from "node:assert/strict";
import { AmbientEffects } from "../src/render/ambient-effects.js";
import { EffectPool } from "../src/render/particles.js";
import { SceneHistory } from "../src/render/scene-history.js";
import { Sprites } from "../src/render/textures.js";
import type { EventFeed } from "../src/render/api.js";
import { manifest, openingView, unitView } from "./render-kit.js";

test("a new round can show the same gate opening and berry deposit as the previous round", () => {
  const view = openingView();
  const history = new SceneHistory();
  const feed: EventFeed = {
    ticks: [
      {
        tick: 3,
        events: [
          { type: "gateUse", slot: 1, gate: 0, kind: "speed" },
          { type: "berryDeposit", slot: 2, team: 0, hole: 2 },
        ],
      },
    ],
    confirmed: 3,
  };
  const show = (now: number) =>
    history.advance(view, feed, { now, local: 1, sprites: null });
  const opening = show(1);
  assert.ok(opening.effects.length > 0);
  assert.equal(show(2).effects.length, 0);
  assert.equal(history.gateOpened[0], 1);
  assert.equal(history.holePops.get("0:2"), 1);
  history.reset();
  assert.equal(history.gateOpened.length, 0);
  assert.equal(history.holePops.size, 0);
  assert.deepEqual(show(3), opening);
  assert.equal(history.gateOpened[0], 3);
  assert.equal(history.holePops.get("0:2"), 3);
});

test("the first running step after a reset does not inherit a slot's dust cooldown", () => {
  const runner = unitView({ moving: true });
  const view = openingView({ units: [runner] });
  const sprites = new Sprites({ manifest: manifest(), images: new Map() });
  const pool = new EffectPool();
  const ambient = new AmbientEffects(pool);
  const step = (now: number) => ambient.advance(view, sprites, { dt: 0, now });
  step(1);
  assert.equal(pool.particles.length, 1);
  step(1.1);
  assert.equal(pool.particles.length, 1);
  ambient.reset();
  step(1.2);
  assert.equal(pool.particles.length, 2);
  assert.deepEqual(pool.particles[0], pool.particles[1]);
});
