import test from "node:test";
import assert from "node:assert/strict";
import {
  BRAKE,
  GAS,
  TURN,
  VOLT_LEFT,
  VOLT_RIGHT,
} from "../src/engine/input.js";
import { CAPACITY } from "../src/engine/tuning.js";
import { decodeWorld, encodeWorld } from "../src/engine/codec.js";
import { resetBike, stepBike } from "../src/engine/bike.js";
import {
  FINISHED,
  LEVELS,
  LEVEL_COUNT,
  RULES,
  compile,
  createWorld,
  inAir,
  levelProblem,
  stepWorld,
  type Level,
} from "../src/engine/index.js";
import { cos, sin } from "../src/engine/math.js";
import * as basics from "../src/basics.js";
import { RECORDED, rideBits } from "./fixtures/rides.js";

const flat: Level = {
  id: "flat",
  name: "Flat",
  polygons: [
    [
      { x: 0, y: 0 },
      { x: 60, y: 0 },
      { x: 60, y: 12 },
      { x: 0, y: 12 },
    ],
  ],
  start: { x: 4, y: 0.42 },
  objects: [
    { kind: "apple", x: 12, y: 0.8 },
    { kind: "apple", x: 30, y: 6, gravity: 1 },
    { kind: "killer", x: 50, y: 0.6 },
    { kind: "flower", x: 20, y: 0.9 },
  ],
};
const ride = (level: Level, bits: number, steps: number) => {
  const prepared = compile(level),
    bike = resetBike(prepared);
  let taken = 0n,
    flags = 0;
  for (let step = 0; step < steps && !flags; step++) {
    const outcome = stepBike(
      prepared,
      bike,
      bits,
      step === 0 ? bits : 0,
      taken,
    );
    taken = outcome.taken;
    flags = outcome.flags;
  }
  return { bike, taken, flags };
};

test("the service's constants are the engine's", () => {
  assert.equal(basics.CAPACITY, CAPACITY);
  assert.equal(basics.LEVEL_COUNT, LEVEL_COUNT);
  assert.equal(LEVELS.length, 557);
  assert.equal(LEVELS[0]!.name, "Warm Up");
  assert.equal(LEVELS[53]!.name, "Apple Harvest");
  assert.equal(LEVELS[30]!.name, "Animal Farm");
  assert.equal(LEVELS[0]!.polygons.length, 1, "grass is decorative");
  assert.equal(LEVELS[0]!.polygons[0]!.length, 16);
  assert.equal(LEVELS[0]!.faceLeft, true, "original starting orientation");
  assert.ok(LEVELS[10]!.objects.some((object) => object.gravity));
  assert.match(RULES, /^elasto-fuse-\d+$/);
});

test("the engine's sine and cosine agree with the library's to a part in a million million", () => {
  for (let x = -40; x <= 40; x += 0.0137) {
    assert.ok(Math.abs(sin(x) - Math.sin(x)) < 1e-11, `sin ${x}`);
    assert.ok(Math.abs(cos(x) - Math.cos(x)) < 1e-11, `cos ${x}`);
  }
});

test("every level is playable: valid, a start in the air and unique ids", () => {
  const ids = new Set<string>();
  for (const level of LEVELS) {
    assert.equal(levelProblem(level), undefined, level.id);
    assert.ok(inAir(level, level.start.x, level.start.y), `${level.id} start`);
    assert.ok(!ids.has(level.id));
    ids.add(level.id);
  }
});

test("gas drives the bike the way it faces, a turn reverses that, the brake stops it", () => {
  const forward = ride(flat, GAS, 160).bike;
  assert.ok(forward.fx > 4.85 + 1.5 && forward.fvx > 3);
  const prepared = compile(flat),
    bike = resetBike(prepared);
  stepBike(prepared, bike, TURN | GAS, TURN | GAS, 0n);
  for (let step = 0; step < 100; step++) stepBike(prepared, bike, GAS, 0, 0n);
  assert.equal(bike.flipped, 0);
  const leftwardVelocityThreshold = -2;
  assert.ok(bike.fvx < leftwardVelocityThreshold, "facing left it drives left");
  for (let step = 0; step < 240; step++) stepBike(prepared, bike, BRAKE, 0, 0n);
  assert.ok(Math.abs(bike.fvx) < 1.5, "braked to a crawl");
});

test("a volt turns the bike in the air, one way each, and waits before the next", () => {
  const prepared = compile({ ...flat, start: { x: 30, y: 8 } });
  const spin = (bits: number) => {
    const bike = resetBike(prepared);
    for (let step = 0; step < 30; step++) stepBike(prepared, bike, bits, 0, 0n);
    return bike.frot;
  };
  assert.ok(spin(VOLT_LEFT) > 0.5, "left is counter-clockwise");
  const clockwiseThreshold = -0.5;
  assert.ok(spin(VOLT_RIGHT) < clockwiseThreshold, "right is clockwise");
  const bike = resetBike(prepared);
  stepBike(prepared, bike, VOLT_LEFT, 0, 0n);
  const first = bike.lastVolt;
  for (let step = 0; step < 40; step++)
    stepBike(prepared, bike, VOLT_LEFT, 0, 0n);
  assert.equal(bike.lastVolt, first, "held, it does not volt again at once");
});

test("apples are eaten, the flower waits for all of them, a killer and the head on the ground kill", () => {
  const some = ride(flat, GAS, 400);
  assert.equal(some.taken, 1n, "the apple on the way, not the one in the sky");
  assert.equal(some.flags, 0, "the flower lets it by");
  const onward = ride(flat, GAS, 2000);
  assert.equal(onward.flags, 1, "and the killer further on does not");
  const one: Level = { ...flat, objects: [flat.objects[0]!, flat.objects[3]!] };
  const home = ride(one, GAS, 600);
  assert.equal(home.flags, 2);
  assert.equal(home.taken, 1n);
  // Upside down in the air, the head lands first.
  const prepared = compile(flat),
    bike = resetBike(prepared);
  Object.assign(bike, { frot: Math.PI });
  let flags = 0;
  for (let step = 0; step < 200 && !flags; step++)
    flags = stepBike(prepared, bike, 0, 0, 0n).flags;
  assert.equal(flags, 1);
});

test("apple masks retain bits above 31 in physics and checkpoints", () => {
  const many: Level = {
    ...flat,
    objects: [
      ...Array.from({ length: 40 }, () => ({
        kind: "apple" as const,
        x: 12,
        y: 0.8,
      })),
      { kind: "flower", x: 20, y: 0.9 },
    ],
  };
  const outcome = ride(many, GAS, 600);
  assert.equal(outcome.taken, (1n << 40n) - 1n);
  assert.equal(outcome.flags, 2, "all forty apples permit finishing");
  const level = LEVELS.findIndex(
    (candidate) =>
      candidate.objects.filter((o) => o.kind === "apple").length > 32,
  );
  assert.ok(level >= 0);
  const world = createWorld(["a"], level, 0);
  world.riders[0]!.taken = 1n << 32n;
  const fields = encodeWorld(world);
  assert.equal(decodeWorld(fields)!.riders[0]!.taken, 1n << 32n);
  for (const bad of ["-1", "01", "1.5", "1e3", "18446744073709551616", 1]) {
    const invalid = encodeWorld(world);
    (invalid[6] as unknown[])[2] = bad;
    assert.equal(decodeWorld(invalid), undefined, String(bad));
  }
});

test("a gravity apple turns gravity for the rider that ate it", () => {
  const up: Level = {
    ...flat,
    objects: [{ kind: "apple", x: 5.7, y: 0.8, gravity: 1 }, flat.objects[3]!],
  };
  const { bike, taken } = ride(up, 0, 120);
  assert.equal(taken, 1n);
  assert.equal(bike.gravity, 0);
  assert.ok(bike.fvy > 0 || bike.fy > 2, "it falls upwards");
});

test("the recorded rides finish their level on the recorded step", () => {
  assert.equal(RECORDED.rules, RULES, "re-record the rides with the rules");
  const indexOf = new Map(LEVELS.map((level, index) => [level.id, index]));
  const ids = Object.keys(RECORDED.rides);
  assert.ok(ids.length > 0, "at least one ride is recorded");
  for (const id of ids) {
    const index = indexOf.get(id);
    assert.notEqual(index, undefined, `${id} is a level in the tour`);
    const recorded = RECORDED.rides[id]!;
    const world = createWorld(["solver"], index!, 0);
    let steps = 0;
    for (const bits of rideBits(id)) {
      stepWorld(world, [bits], [true]);
      steps++;
      if (world.riders[0]!.status === FINISHED) break;
    }
    assert.equal(world.riders[0]!.status, FINISHED, id);
    assert.equal(steps, recorded.steps, id);
    assert.equal(world.phase, "over");
  }
});
