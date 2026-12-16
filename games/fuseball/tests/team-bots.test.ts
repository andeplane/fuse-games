import test from "node:test";
import assert from "node:assert/strict";
import {
  botInput,
  copyWorld,
  createWorld,
  decodeWorld,
  encodeWorld,
  paceTick,
  stepWorld,
  type World,
} from "../src/engine/index.js";
import { ids, playing } from "./fixtures/teams.js";
function botTick(world: World): void {
  const count = paceTick(world);
  const inputs = new Map(
    world.riders.map((rider) => [rider.id, botInput(world, rider)]),
  );
  for (let step = 0; step < count; step++) stepWorld(world, inputs);
}

test("a 3v3 of bots replays to the same bits, from the start and from a copy taken on the way", () => {
  const first = createWorld("backbone", ids(6)),
    second = createWorld("backbone", ids(6));
  let branch: World | undefined;
  for (let tick = 0; tick < 500; tick++) {
    botTick(first);
    botTick(second);
    if (tick === 180) branch = copyWorld(first);
    else if (branch) botTick(branch);
    if (tick % 50 === 0)
      assert.ok(decodeWorld(encodeWorld(first)), `sound at tick ${tick}`);
  }
  assert.deepEqual(encodeWorld(second), encodeWorld(first));
  assert.deepEqual(encodeWorld(branch!), encodeWorld(first), "a rollback");
  assert.ok(
    first.riders.some((rider) => rider.jumps > 0) && first.ball.bounces > 0,
    "they played",
  );
});

test("bots finish a 2v2, and both sides' riders go for the ball while one minds the goal", () => {
  const world = createWorld("uplink", ids(4));
  let ticks = 0;
  while (world.phase !== "over" && ticks < 20 * 420) {
    botTick(world);
    ticks++;
  }
  assert.equal(world.phase, "over", "a winner inside seven minutes");
  assert.ok(decodeWorld(encodeWorld(world)));
  // The keeper: of two bots on a side, only the one nearer the ball closes on it at the start.
  const fresh = playing(4);
  const far = (index: number) =>
    Math.abs(fresh.riders[index]!.x - fresh.ball.x) +
    Math.abs(fresh.riders[index]!.y - fresh.ball.y);
  const before = [0, 2].map(far);
  for (let tick = 0; tick < 40; tick++) botTick(fresh);
  const after = [0, 2].map(far);
  assert.ok(after[0]! < before[0]!, "the nearer rider goes for the ball");
  assert.ok(
    before[1]! - after[1]! < before[0]! - after[0]!,
    "the other holds back",
  );
});
