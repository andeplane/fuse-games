import test from "node:test";
import assert from "node:assert/strict";
import { type BurstEffect, type Effect } from "../src/render/effect-plan.js";
import {
  BERRY_COLORS,
  EffectPool,
  GOLD_COLORS,
  MAX_PARTICLES,
  RING_LIFE,
  TEXT_LIFE,
  WHITE_COLORS,
  burstParticles,
  circlePoints,
  easeOutBack,
  toneColors,
} from "../src/render/particles.js";
import { SHAKE_REACH, SHAKE_SECONDS, Shake } from "../src/render/shake.js";

test("a full knock shakes about two pixels for eight tenths of a second", () => {
  const shake = new Shake();
  assert.deepEqual(shake.offset(), { x: 0, y: 0 });
  shake.add(0.4);
  assert.equal(shake.level, 0.4);
  shake.add(0.3);
  assert.equal(shake.level, 0.4, "the strongest knock wins, they do not add");
  shake.add(5);
  assert.equal(shake.level, 1);
  shake.add(-1);
  assert.equal(shake.level, 1);
  let furthest = 0;
  for (let i = 0; i < 60; i += 1) {
    shake.tick(1 / 240);
    const { x, y } = shake.offset();
    assert.ok(Number.isInteger(x) && Number.isInteger(y), "whole pixels");
    assert.ok(Math.abs(x) <= SHAKE_REACH && Math.abs(y) <= SHAKE_REACH);
    furthest = Math.max(furthest, Math.abs(x), Math.abs(y));
  }
  assert.equal(furthest, SHAKE_REACH);
  const before = shake.level;
  shake.tick(-3);
  assert.equal(shake.level, before);
  shake.tick(SHAKE_SECONDS / 2);
  assert.ok(shake.level > 0, "still going after half the time");
  shake.tick(SHAKE_SECONDS / 2);
  assert.equal(shake.level, 0);
  assert.deepEqual(shake.offset(), { x: 0, y: 0 });
});

const burst: BurstEffect = {
  kind: "burst",
  x: 100,
  y: 50,
  tone: "team",
  team: 0,
  count: 12,
  speed: 80,
  life: 0.5,
};
/** A fixed sequence standing in for Math.random. */
function sequence(): () => number {
  let n = 0;
  return () => {
    n = (n + 0.37) % 1;
    return n;
  };
}

test("tones pick their colours and a burst throws its pixels all round", () => {
  const ramp = ["#000", "#111", "#222", "#333"];
  assert.deepEqual(toneColors("team", ramp), ["#222", "#333", "#ffffff"]);
  assert.equal(toneColors("team", []), WHITE_COLORS);
  assert.equal(toneColors("berry", ramp), BERRY_COLORS);
  assert.equal(toneColors("gold", ramp), GOLD_COLORS);
  assert.equal(toneColors("white", ramp), WHITE_COLORS);
  const particles = burstParticles(burst, ["#abc"], sequence());
  assert.equal(particles.length, 12);
  assert.ok(
    particles.every((p) => p.x === 100 && p.y === 50 && p.color === "#abc"),
  );
  assert.ok(particles.every((p) => p.life > 0.29 && p.life <= 0.5));
  assert.ok(particles.some((p) => p.vx > 0) && particles.some((p) => p.vx < 0));
  assert.ok(
    particles.some((p) => p.size === 2) && particles.some((p) => p.size === 1),
  );
  assert.equal(burstParticles(burst, [], sequence())[0]?.color, "#ffffff");
  assert.deepEqual(
    burstParticles(burst, ["#abc"], sequence()),
    particles,
    "same dice, same burst",
  );
});

test("the pool starts effects, moves them and drops them when they finish", () => {
  const pool = new EffectPool(sequence());
  const ramp = (): readonly string[] => ["#000", "#111", "#222", "#333"];
  const duration = (sheet: string): number => (sheet === "known" ? 0.3 : 0);
  const effects: Effect[] = [
    burst,
    { kind: "ring", x: 1, y: 2, tone: "white", team: -1, radius: 10 },
    { kind: "text", x: 1, y: 2, text: "1", tone: "berry", team: 0 },
    { kind: "sprite", sheet: "known", x: 1, y: 2, flip: false },
    { kind: "sprite", sheet: "unknown", x: 1, y: 2, flip: false },
  ];
  for (const effect of effects) pool.add(effect, ramp, duration);
  assert.equal(pool.particles.length, 12);
  assert.equal(pool.count, 15, "the sheet nobody knows is not started");
  pool.tick(0.1, duration);
  assert.equal(pool.count, 15);
  assert.ok(pool.particles.every((p) => p.age === 0.1 && p.x !== 100));
  pool.tick(-1, duration);
  assert.equal(pool.sprites[0]?.age, 0.1, "time does not run backwards");
  pool.tick(0.25, duration);
  assert.equal(pool.sprites.length, 0);
  assert.equal(pool.rings.length, 1);
  pool.tick(RING_LIFE - 0.2, duration);
  assert.equal(pool.rings.length, 0);
  assert.equal(pool.particles.length, 0);
  assert.equal(pool.texts.length, 1);
  pool.tick(TEXT_LIFE, duration);
  assert.equal(pool.count, 0);
  pool.add(burst, ramp, duration);
  pool.clear();
  assert.equal(pool.count, 0);
});

test("particles wrap with the screen and the pool has a ceiling", () => {
  const pool = new EffectPool();
  const particle = {
    x: 478,
    y: 10,
    vx: 40,
    vy: 0,
    age: 0,
    life: 5,
    color: "#fff",
    size: 1,
    gravity: 100,
  };
  pool.push([particle, { ...particle, x: 2, vx: -40 }]);
  pool.tick(0.1, () => 0);
  assert.ok(Math.abs((pool.particles[0]?.x ?? 0) - 2) < 1e-9);
  assert.ok(Math.abs((pool.particles[1]?.x ?? 0) - 478) < 1e-9);
  assert.ok((pool.particles[0]?.vy ?? 0) > 0, "gravity pulls");
  pool.push(
    Array.from({ length: MAX_PARTICLES + 50 }, () => ({
      ...particle,
      color: "#new",
    })),
  );
  assert.equal(pool.particles.length, MAX_PARTICLES);
  assert.ok(
    pool.particles.every((p) => p.color === "#new"),
    "the oldest go first",
  );
});

test("a ring is a one-pixel circle and a banner lands with a little overshoot", () => {
  assert.deepEqual(circlePoints(0), [[0, 0]]);
  assert.deepEqual(circlePoints(-3), [[0, 0]]);
  for (const r of [1, 4, 9]) {
    const points = circlePoints(r);
    assert.equal(
      new Set(points.map(([x, y]) => `${x},${y}`)).size,
      points.length,
      "each once",
    );
    for (const [x, y] of points)
      assert.ok(
        Math.abs(Math.hypot(x, y) - r) < 1,
        `${x},${y} is on radius ${r}`,
      );
    assert.ok(points.length >= r * 4);
  }
  assert.ok(Math.abs(easeOutBack(0)) < 1e-9);
  assert.equal(easeOutBack(1), 1);
  assert.equal(easeOutBack(7), 1);
  assert.ok(Math.abs(easeOutBack(-1)) < 1e-9);
  assert.ok(easeOutBack(0.7) > 1, "past the end before settling");
});
