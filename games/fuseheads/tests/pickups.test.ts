import assert from "node:assert/strict";
import test from "node:test";
import {
  COLUMNS,
  getLevel,
  TILE_WIDTH,
  TILE_HEIGHT,
  type FuseLevel,
} from "../src/levels/index.js";
import { createWorld, type World } from "../src/game/simulation.js";
import { revealPest } from "../src/game/pests.js";
import { revealPickup, stepPickups } from "../src/game/rewards.js";

const row = 10,
  column = 5;
function collect(world: World, level: FuseLevel, code: number) {
  const player = world.players[0]!;
  player.x = (column + 0.5) * TILE_WIDTH;
  player.y = row * TILE_HEIGHT;
  player.respawn = "active";
  revealPickup(world, level, { column, row, code });
  assert.equal(world.pickups.length, 1);
  stepPickups(world, level);
  assert.equal(world.pickups.length, 0);
}

test("slowing a wave changes active pests only, preserving direction and disabled states", () => {
  const level = getLevel(1);
  const world = createWorld(0, [0], 123);
  for (let i = 0; i < 5; i++)
    revealPest(world, level, {
      column: i,
      row,
      index: row * COLUMNS + i,
      code: i === 0 ? 27 : 28,
    });
  assert.deepEqual(
    world.enemies.map((e) => e.type),
    [66, 74, 74, 74, 74],
  );
  world.enemies[0]!.facing = 1;
  world.enemies[1]!.facing = -1;
  world.enemies[2]!.kicked = true;
  world.enemies[3]!.stun = 10;
  world.enemies[4]!.type = 11;
  const protectedPests = structuredClone(world.enemies.slice(2));
  collect(world, level, 12);
  assert.deepEqual(
    world.enemies.slice(0, 2).map((e) => [e.slowed, e.vx]),
    [
      [true, 6 / 16],
      [true, -6 / 16],
    ],
  );
  assert.deepEqual(world.enemies.slice(2), protectedPests);
});

test("restoring an empty block waits for a teammate to move clear and caps at three", () => {
  const world = createWorld(0, [0, 1], 321);
  const source = getLevel(1);
  const tiles = source.tiles.map((n) => (n === 50 ? 0 : n));
  const blockColumn = 10;
  tiles[row * COLUMNS + blockColumn] = 50;
  const level = { ...source, tiles };
  const mate = world.players[1]!;
  mate.respawn = "active";
  mate.x = blockColumn * TILE_WIDTH + 16;
  mate.y = row * TILE_HEIGHT + 16;
  world.tnt = 0;
  collect(world, level, 16);
  assert.equal(world.tnt, 0);
  mate.x += 4 * TILE_WIDTH;
  collect(world, level, 16);
  assert.equal(world.tnt, 1);
  world.tnt = 3;
  collect(world, level, 16);
  assert.equal(world.tnt, 3);
});
