import { addScore, revealPickup, stepPickups } from "./rewards.js";
import {
  COLUMNS,
  TILE_HEIGHT,
  TILE_WIDTH,
  type FuseLevel as Level,
} from "../levels/index.js";
import {
  ENEMY_HEIGHT,
  ENEMY_RADIUS,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  HEIGHT,
  WIDTH,
  SIXTEENTH,
  tile,
  solid,
  floorMotion,
  floorTile,
  random,
  shiftBlock,
  walk,
  type Body,
} from "./playfield.js";
import { bonkPests, revealPest, spawnPest, stepPest } from "./pests.js";

import {
  levelFor,
  spawnPlayer,
  type Enemy,
  type Player,
  type World,
} from "./world.js";
import { stepRuler } from "./rulers.js";
import { blastBat, stepHazards } from "./hazards.js";

export const SIM_HZ = 30;
export const INPUT_LEFT = 1;
export const INPUT_RIGHT = 2;
export const INPUT_JUMP = 4;
export {
  createWorld,
  type CampaignCarry,
  type Enemy,
  type Pack,
  type Player,
  type World,
} from "./world.js";
export { tile as simulationTileAt };

function bonk(world: World, level: Level, column: number, row: number) {
  const code = tile(world, level, column, row);
  if (code === 2) return;
  const until = world.tick + 7;
  const bump = world.bumps.find((b) => b.column === column && b.row === row);
  if (bump) bump.until = until;
  else world.bumps.push({ column, row, until });
  const blast = code === 50 || code === 51;
  if (blast) {
    world.tnt--;
    blastBat(world.hazards);
  }
  if (code === 9) {
    world.broken.push(row * COLUMNS + column);
  }
  if (code === 26) armExplosion(world, column, row);
  if (code === 8) shiftBlock(world, level, column, row, -1);
  bonkPests(world, level, column, row, blast);
  const index = row * COLUMNS + column;
  if (world.revealed.includes(index)) return;
  if (code === 27 || code === 28) {
    world.revealed.push(index);
    revealPest(world, level, { column, row, index, code });
  } else if (code >= 11 && code <= 23) {
    world.revealed.push(index);
    revealPickup(world, level, { column, row, code });
  }
}

function armExplosion(world: World, column: number, row: number) {
  if (!world.explosions.some((b) => b.column === column && b.row === row))
    world.explosions.push({ column, row, age: 0 });
}

function hitByExplosion(level: Level, e: Enemy) {
  if (e.ruler) {
    if (!e.ruler.guard && !e.ruler.flash) {
      e.hp--;
      e.ruler.guard = 24;
      e.vy = -8;
      e.grounded = false;
    }
  } else {
    e.hp = 0;
    e.kicked = true;
    e.vy = -level.physics.springJump * SIXTEENTH;
    e.grounded = false;
  }
}

function stepExplosions(world: World, level: Level) {
  for (const bomb of world.explosions) {
    bomb.age++;
    if (bomb.age < 32) continue;
    const left = bomb.column * TILE_WIDTH - 10,
      top = bomb.row * TILE_HEIGHT - 18;
    const overlaps = (b: Body, radius: number, height: number) =>
      b.x + radius > left &&
      b.x - radius < left + 52 &&
      b.y > top &&
      b.y - height < top + 52;
    for (const p of world.players)
      if (overlaps(p, PLAYER_RADIUS, PLAYER_HEIGHT)) damage(world, level, p);
    for (const e of world.enemies) {
      if (
        !e.hp ||
        e.kicked ||
        !overlaps(e, e.ruler ? 48 : ENEMY_RADIUS, e.ruler ? 96 : ENEMY_HEIGHT)
      )
        continue;
      hitByExplosion(level, e);
    }
  }
  world.explosions = world.explosions.filter((b) => b.age < 40);
}

function overhead(world: World, level: Level, player: Player, oldHead: number) {
  if (player.vy >= 0) return;
  const head = player.y - PLAYER_HEIGHT;
  const row = Math.floor(head / TILE_HEIGHT);
  if (Math.floor(oldHead / TILE_HEIGHT) === row) return;
  const candidates = [
    player.x,
    player.x - PLAYER_RADIUS,
    player.x + PLAYER_RADIUS - SIXTEENTH,
  ];
  for (const x of candidates) {
    const col = Math.floor(x / TILE_WIDTH);
    if (!solid(tile(world, level, col, row))) continue;
    player.y = (row + 1) * TILE_HEIGHT + PLAYER_HEIGHT;
    player.vy = 0;
    bonk(world, level, col, row);
    return;
  }
}
function damage(world: World, level: Level, player: Player) {
  if (player.respawn !== "active" || player.invincible || !player.lives) return;
  player.lives--;
  if (player.lives) {
    Object.assign(player, spawnPlayer(level, player.slot, player));
    player.y = 490 + PLAYER_HEIGHT;
    player.vy = -180 * SIXTEENTH;
    player.respawn = "rising";
  } else {
    player.vx = 0;
    player.vy = 0;
  }
  if (world.players.every((p) => p.lives === 0)) world.outcome = "lost";
}

function readInput(p: Player, keys: number) {
  const jump = Boolean(keys & INPUT_JUMP && !(p.held & INPUT_JUMP));
  p.held = keys;
  if (p.reversed > 0) {
    p.reversed--;
    keys =
      (keys & INPUT_JUMP) |
      (keys & INPUT_LEFT ? INPUT_RIGHT : 0) |
      (keys & INPUT_RIGHT ? INPUT_LEFT : 0);
  }
  return { keys, jump };
}

function respawn(p: Player, jump: boolean) {
  p.respawnTicks++;
  if (p.respawn === "rising") {
    p.y = Math.max(416 + PLAYER_HEIGHT, p.y + p.vy);
    if (p.y === 416 + PLAYER_HEIGHT) {
      p.vy = 0;
      p.respawn = "waiting";
      p.respawnTicks = 0;
    }
  } else if (p.respawn === "waiting" && (jump || p.respawnTicks > 900)) {
    p.respawn = "climbing";
    p.respawnTicks = 0;
  } else if (p.respawn === "climbing") {
    p.y -= 3;
    if (p.respawnTicks === 16) {
      p.respawn = "active";
      p.respawnTicks = 0;
    }
  }
}

function steer(world: World, level: Level, p: Player, keys: number) {
  const { acceleration, maxSpeed, friction } = level.physics;
  const direction = keys & INPUT_LEFT ? -1 : keys & INPUT_RIGHT ? 1 : 0;
  if (direction) {
    p.facing = direction;
    if (direction * p.vx < (maxSpeed + (p.power === 11 ? 64 : 0)) * SIXTEENTH)
      p.vx += direction * (acceleration + (p.power === 11 ? 8 : 0)) * SIXTEENTH;
  } else if (!p.grounded || floorTile(world, level, p.x, p.y) !== 25)
    p.vx -= Math.sign(p.vx) * Math.min(Math.abs(p.vx), friction * SIXTEENTH);
}

function landOnTile(world: World, level: Level, p: Player, impact: number) {
  const under = p.grounded ? floorTile(world, level, p.x, p.y) : 0;
  if (
    p.grounded &&
    ((under === 8 && impact > 9) || under === 9 || under === 26)
  ) {
    const col = Math.floor(p.x / TILE_WIDTH),
      row = Math.floor(p.y / TILE_HEIGHT);
    if (under === 8) shiftBlock(world, level, col, row, 1);
    else if (under === 26) armExplosion(world, col, row);
    else if (!world.broken.includes(row * COLUMNS + col))
      world.broken.push(row * COLUMNS + col);
  }
  if (under === 4)
    p.vx = Math.sign(p.vx) * Math.min(Math.abs(p.vx), 6 * SIXTEENTH);
  return under;
}

function jumpFromTile(
  level: Level,
  p: Player,
  { under, jump, wall }: { under: number; jump: boolean; wall: boolean },
) {
  if (jump && under !== 7 && (p.grounded || wall)) {
    p.vy = -level.physics.jump * SIXTEENTH;
    p.y -= 1;
    p.grounded = false;
  }
  if (under === 5 || under === 6) {
    p.vy =
      -(
        level.physics.springJump * 2 +
        (under === 5
          ? jump
            ? -30
            : -50
          : jump
            ? Math.floor(level.physics.jump / 8)
            : 0)
      ) * SIXTEENTH;
    p.grounded = false;
  }
}

function movePlayer(world: World, level: Level, p: Player, input: number) {
  if (!p.lives) return;
  if (p.invincible) p.invincible--;
  const { keys, jump } = readInput(p, input);
  if (p.respawn !== "active") return respawn(p, jump);
  if (p.powerTicks && !--p.powerTicks) p.power = 0;
  const oldHead = p.y - PLAYER_HEIGHT;
  const wall = walk(world, level, p, PLAYER_RADIUS, PLAYER_HEIGHT);
  const impact = p.vy;
  p.y += p.vy;
  overhead(world, level, p, oldHead);
  floorMotion(world, level, p, PLAYER_RADIUS);
  steer(world, level, p, keys);
  const under = landOnTile(world, level, p, impact);
  jumpFromTile(level, p, { under, jump, wall });
  if (under === 24) damage(world, level, p);
  if (p.power === 13 && !p.grounded && p.vy < 15)
    p.vy += (level.physics.gravity > 10 ? 10 : 2) * SIXTEENTH;
  if (p.x < 0) p.x = WIDTH;
  else if (p.x > WIDTH) p.x = 0;
  if (p.y > HEIGHT + PLAYER_HEIGHT) damage(world, level, p);
}

function enemyStep(world: World, level: Level, enemy: Enemy) {
  if (enemy.ruler) {
    if (enemy.hp > 0)
      stepRuler(world, level, enemy, (p) => damage(world, level, p));
    return;
  }
  stepPest(world, level, enemy);
}

function touchesPlayer(enemy: Enemy, p: Player) {
  const xLimit = enemy.stun ? 34 : 35;
  return !(
    !p.lives ||
    p.respawn !== "active" ||
    Math.abs(enemy.x - p.x) >= xLimit ||
    enemy.y - (enemy.stun ? 0 : 3) <=
      p.y - PLAYER_HEIGHT + (enemy.stun ? 10 : 15) ||
    enemy.y - ENEMY_HEIGHT + (enemy.stun ? 5 : 10) >= p.y - 5
  );
}

function touchPest(world: World, level: Level, enemy: Enemy) {
  if (enemy.ruler || enemy.kicked || !enemy.hp) return;
  const spec = level.pests[enemy.id];
  for (const p of world.players) {
    if (!touchesPlayer(enemy, p)) continue;
    if (enemy.type === 74 && !p.invincible) {
      p.reversed = 302;
      enemy.hp = 0;
      break;
    }
    if (enemy.stun || p.invincible) {
      enemy.hp = 0;
      enemy.stun = 0;
      if (spec) addScore(p, spec.points + enemy.anger * 50);
      enemy.kicked = true;
      enemy.grounded = false;
      enemy.vx = p.vx;
      enemy.vy = -level.physics.springJump * SIXTEENTH;
      break;
    } else damage(world, level, p);
  }
}

function liftPlayers(world: World, level: Level) {
  for (const lower of world.players) {
    if (!lower.lives || lower.vy >= 0 || lower.respawn !== "active") continue;
    for (const upper of world.players) {
      if (
        upper === lower ||
        !upper.lives ||
        upper.respawn !== "active" ||
        Math.abs(upper.x - lower.x) >= 24
      )
        continue;
      const top = lower.y - PLAYER_HEIGHT;
      if (upper.y >= top && upper.y < top - lower.vy) {
        upper.vy = lower.vy - level.physics.gravity * SIXTEENTH;
        upper.grounded = false;
      }
    }
  }
}

/** One reference update. The last held mask is part of each player so a rollback
 * preserves jump edges. The caller supplies one mask for each physical slot. */
export function stepWorld(
  world: World,
  inputs: readonly number[],
  level: Level = levelFor(world),
): void {
  if (world.outcome !== "playing") return;
  world.tick++;
  world.bumps = world.bumps.filter((b) => b.until > world.tick);
  for (const enemy of world.enemies) enemyStep(world, level, enemy);
  for (const p of world.players)
    movePlayer(world, level, p, (inputs[p.slot] ?? 0) & 7);
  liftPlayers(world, level);
  for (const enemy of world.enemies) touchPest(world, level, enemy);
  stepExplosions(world, level);
  world.enemies = world.enemies.filter(
    (e) =>
      e.hp > 0 ||
      (e.kicked && e.y <= HEIGHT + 96 && e.x >= -100 && e.x <= WIDTH + 100),
  );
  spawnPest(world, level);
  stepHazards(
    world,
    level,
    (p) => damage(world, level, p),
    (col, row) => solid(tile(world, level, col, row)),
    () => random(world),
  );
  stepPickups(world, level);
  if (
    world.outcome === "playing" &&
    world.nextPest === level.pests.length &&
    !world.enemies.some((e) => e.id < 1000)
  )
    world.outcome = "cleared";
}

export { validWorld } from "./simulation-checkpoint.js";
