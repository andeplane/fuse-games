import {
  COLUMNS,
  TILE_HEIGHT,
  TILE_WIDTH,
  type FuseLevel as Level,
} from "../levels/index.js";
import {
  HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  SIXTEENTH,
  solid,
  tile,
} from "./playfield.js";
import type { Player, World } from "./world.js";

const MAX_SCORE = 99_999_999;

export function addScore(player: Player, points: number) {
  const old = player.score;
  player.score = Math.min(MAX_SCORE, old + points);
  player.lives = Math.min(
    99,
    player.lives + Math.floor(player.score / 10000) - Math.floor(old / 10000),
  );
}

export function revealPickup(
  world: World,
  level: Level,
  { column, row, code }: { column: number; row: number; code: number },
) {
  if (
    code <= 16 ||
    code === 23 ||
    world.players.filter((p) => p.lives > 0).length === 2
  )
    world.pickups.push({
      column,
      row,
      type: code === 23 ? 17 : code >= 17 ? code - 6 : code,
      y: row * TILE_HEIGHT,
      vy: -(Math.trunc(level.physics.springJump / 2) + 80) * SIXTEENTH,
      age: 0,
    });
}

type Pickup = World["pickups"][number];

function movePickup(world: World, level: Level, pickup: Pickup) {
  pickup.y += pickup.vy;
  const floor = Math.floor(pickup.y / TILE_HEIGHT);
  if (pickup.vy >= 0 && solid(tile(world, level, pickup.column, floor))) {
    pickup.vy = 0;
    pickup.y = floor * TILE_HEIGHT;
  } else {
    const ceiling = Math.floor((pickup.y - TILE_HEIGHT) / TILE_HEIGHT);
    if (pickup.vy < 0 && solid(tile(world, level, pickup.column, ceiling))) {
      pickup.y = (ceiling + 2) * TILE_HEIGHT;
      pickup.vy = 0;
    } else if (pickup.vy + 17 * SIXTEENTH < 15)
      pickup.vy += 2 * level.physics.gravity * SIXTEENTH;
  }
}

function slowPests(world: World) {
  for (const e of world.enemies) {
    if (!e.kicked && !e.stun && !e.ruler && e.type !== 11) {
      e.slowed = true;
      e.vx = e.facing * 6 * SIXTEENTH;
    }
  }
}

function restoreTnt(world: World, level: Level) {
  const cell = level.tiles.indexOf(50),
    left = (cell % COLUMNS) * TILE_WIDTH,
    top = Math.floor(cell / COLUMNS) * TILE_HEIGHT;
  const obstructed =
    world.tnt === 0 &&
    world.players.some(
      (p) =>
        p.lives &&
        p.respawn === "active" &&
        p.x + PLAYER_RADIUS > left &&
        p.x - PLAYER_RADIUS < left + 64 &&
        p.y > top &&
        p.y - PLAYER_HEIGHT < top + 32,
    );
  if (!obstructed) world.tnt = Math.min(3, world.tnt + 1);
}

function collectPickup(world: World, level: Level, p: Player, pickup: Pickup) {
  switch (pickup.type) {
    case 11:
    case 13:
      p.power = pickup.type;
      p.powerTicks = level.gemDuration;
      break;
    case 12:
      slowPests(world);
      break;
    case 14:
      addScore(p, 5000);
      break;
    case 15:
      p.lives = Math.min(99, p.lives + 1);
      break;
    case 16:
      if (level.tiles.includes(50)) restoreTnt(world, level);
      break;
    case 17:
      p.invincible = 302;
      break;
  }
}

export function stepPickups(world: World, level: Level) {
  for (const pickup of [...world.pickups]) {
    const x = (pickup.column + 0.5) * TILE_WIDTH;
    if (pickup.age > 0) movePickup(world, level, pickup);
    pickup.age++;
    if (pickup.age > level.gemDuration || pickup.y > HEIGHT + TILE_HEIGHT) {
      world.pickups.splice(world.pickups.indexOf(pickup), 1);
      continue;
    }
    const p = world.players.find(
      (p) =>
        p.lives &&
        p.respawn === "active" &&
        Math.abs(x - p.x) < 37 &&
        pickup.y - 5 > p.y - PLAYER_HEIGHT &&
        pickup.y - TILE_HEIGHT + 5 < p.y,
    );
    if (p) {
      collectPickup(world, level, p, pickup);
      world.pickups.splice(world.pickups.indexOf(pickup), 1);
    }
  }
}
