import test from "node:test";
import assert from "node:assert/strict";
import { BRAKE, GAS, RESTART, VOLT_LEFT } from "../src/engine/input.js";
import {
  COUNTDOWN,
  RACE_GRACE,
  RACE_LIMIT,
  RIDER_AHEAD,
} from "../src/engine/tuning.js";
import { decodeWorld, encodeWorld } from "../src/engine/codec.js";
import { resetBike } from "../src/engine/bike.js";
import {
  DEAD,
  FINISHED,
  LEVELS,
  RIDING,
  compile,
  createWorld,
  ranking,
  stepWorld,
  toView,
  type World,
} from "../src/engine/index.js";
import { rideBits } from "./fixtures/rides.js";

const race = (ids: string[], countdown = 0): World =>
  createWorld(ids, 0, countdown);
const steps = (
  world: World,
  count: number,
  inputs: number[],
  present = inputs.map(() => true),
) => {
  for (let i = 0; i < count; i++) stepWorld(world, inputs, present);
};

test("a race counts down, then every rider rides its own run", () => {
  const world = race(["a", "b"], COUNTDOWN);
  steps(world, COUNTDOWN - 1, [GAS, 0]);
  assert.equal(world.phase, "countdown");
  assert.equal(world.riders[0]!.bike.fvx, 0, "nobody moves before the start");
  steps(world, 1, [GAS, 0]);
  assert.equal(world.phase, "racing");
  for (const bits of rideBits(LEVELS[0]!.id)) {
    stepWorld(world, [bits, 0], [true, true]);
    if (world.riders[0]!.taken) break;
  }
  const [a, b] = world.riders;
  assert.ok(a!.bike.fx > b!.bike.fx + 3);
  assert.equal(a!.taken, 1n, "a ate its first apple");
  assert.equal(b!.taken, 0n, "which is still there for b");
  assert.deepEqual(ranking(world), [0, 1], "more apples ranks first");
});

test("a restart puts the rider back with its apples, and counts; held through, it restarts once", () => {
  const world = race(["a"]);
  for (const bits of rideBits(LEVELS[0]!.id)) {
    stepWorld(world, [bits], [true]);
    if (world.riders[0]!.taken) break;
  }
  assert.equal(world.riders[0]!.taken, 1n);
  const before = world.step;
  steps(world, 5, [RESTART]);
  const rider = world.riders[0]!;
  assert.equal(rider.taken, 0n);
  assert.equal(rider.deaths, 1);
  assert.equal(rider.run, 4);
  assert.equal(world.step, before + 5, "the race clock runs on");
});

test("a crash waits, then restarts by itself; the first home wins and the race closes after the grace", () => {
  const world = race(["a", "b"]);
  const bits = rideBits(LEVELS[0]!.id);
  // b rides into the ground on its head; a rides the recorded ride home.
  Object.assign(world.riders[1]!.bike, { frot: Math.PI });
  let crashed = 0;
  for (const held of bits) {
    stepWorld(world, [held, 0], [true, true]);
    if (world.riders[1]!.status === DEAD) crashed++;
    if (world.riders[0]!.status === FINISHED) break;
  }
  assert.ok(crashed > 0, "b crashed");
  assert.equal(world.riders[1]!.deaths, 1);
  assert.equal(world.riders[1]!.status, RIDING, "and was put back");
  assert.equal(world.phase, "racing", "the race waits for b");
  const finish = world.riders[0]!.finish;
  assert.equal(world.close, finish + RACE_GRACE);
  assert.deepEqual(ranking(world), [0, 1]);
  assert.equal(toView(world).riders[0]!.place, 1);
  steps(world, RACE_GRACE - 1, [0, 0]);
  assert.equal(world.phase, "racing");
  steps(world, 1, [0, 0]);
  assert.equal(world.phase, "over");
  const before = JSON.stringify(encodeWorld(world));
  steps(world, 10, [GAS, GAS]);
  assert.equal(
    JSON.stringify(encodeWorld(world)),
    before,
    "a closed race does not move",
  );
});

test("the race does not wait for a rider nobody is steering, and closes at the limit regardless", () => {
  const world = race(["a", "b"]);
  for (const held of rideBits(LEVELS[0]!.id)) {
    stepWorld(world, [held, 0], [true, false]);
    if (world.phase === "over") break;
  }
  assert.equal(world.phase, "over");
  assert.equal(world.riders[1]!.status, RIDING);
  const idle = race(["a"]);
  idle.step = RACE_LIMIT - 1;
  steps(idle, 1, [0]);
  assert.equal(idle.phase, "over");
});

test("a world survives its checkpoint exactly and plays on identically; a bad one is refused", () => {
  const world = race(["a", "b"], COUNTDOWN);
  const bits = rideBits(LEVELS[0]!.id);
  for (let step = 0; step < 500; step++) {
    stepWorld(world, [bits[step]!, GAS | VOLT_LEFT], [true, true]);
    if (step % 97 !== 0) continue;
    const copy = decodeWorld(
      JSON.parse(JSON.stringify(encodeWorld(world))) as unknown,
    );
    // A checkpoint carries no negative zero, so compare what a checkpoint can tell apart.
    assert.deepEqual(encodeWorld(copy!), encodeWorld(world));
  }
  const copy = decodeWorld(encodeWorld(world))!;
  steps(world, 200, [GAS, BRAKE]);
  steps(copy, 200, [GAS, BRAKE]);
  assert.deepEqual(encodeWorld(copy), encodeWorld(world));
  const fields = encodeWorld(world);
  const broken = (change: (fields: unknown[]) => void) => {
    const list = JSON.parse(JSON.stringify(fields)) as unknown[];
    change(list);
    return decodeWorld(list);
  };
  assert.ok(broken(() => {}));
  assert.equal(
    broken((f) => (f[0] = -1)),
    undefined,
    "version",
  );
  assert.equal(
    broken((f) => (f[1] = LEVELS.length)),
    undefined,
    "level",
  );
  assert.equal(
    broken((f) => f.push(f[6])),
    undefined,
    "a rider twice",
  );
  assert.equal(
    broken((f) => ((f[6] as unknown[])[1] = FINISHED)),
    undefined,
    "finished without a finish",
  );
  assert.equal(
    broken((f) => (((f[6] as unknown[])[9] as unknown[])[0] = null)),
    undefined,
    "a bike that is not numbers",
  );
  assert.equal(
    broken((f) => (((f[6] as unknown[])[9] as unknown[])[0] = 1e9)),
    undefined,
    "a bike out of the world",
  );
  assert.equal(
    broken(
      (f) => ((f[6] as unknown[])[8] = (f[4] as number) + RIDER_AHEAD + 1),
    ),
    undefined,
    "a rider's clock out of the race's reach",
  );
  assert.equal(decodeWorld(null), undefined);
});

test("a bike flung out of the world dies and waits at the start, in a state a checkpoint holds", () => {
  const world = createWorld(["a"], 0, 0);
  const bike = world.riders[0]!.bike;
  bike.fy = bike.ly = bike.ry = 1999.99;
  bike.fvy = bike.lvy = bike.rvy = 500;
  stepWorld(world, [0], [true]);
  assert.equal(world.riders[0]!.status, DEAD);
  assert.deepEqual(world.riders[0]!.bike, resetBike(compile(LEVELS[0]!)));
  assert.ok(decodeWorld(JSON.parse(JSON.stringify(encodeWorld(world)))));
});
