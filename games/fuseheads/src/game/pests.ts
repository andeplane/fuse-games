import {
  TILE_HEIGHT,
  TILE_WIDTH,
  type FuseLevel as Level,
} from "../levels/index.js";
import { bonkRuler } from "./rulers.js";
import {
  ENEMY_HEIGHT,
  ENEMY_RADIUS,
  HEIGHT,
  SIXTEENTH,
  floorMotion,
  random,
  walk,
  type Facing,
} from "./playfield.js";
import type { Enemy, Player, World } from "./world.js";

/** A second blow awakens a stunned pest. An escape or recovery makes its next pass faster. */
function enrage(enemy: Enemy, level: Level) {
  const spec = level.pests[enemy.id];
  if (!spec || enemy.type === 27) return;
  const speed = Math.abs(spec.speed),
    growth = Math.abs(spec.temper);
  if (growth && speed + (enemy.anger + 1) * growth <= 2 * (speed + growth - 1))
    enemy.anger++;
}
function toggleStun(enemy: Enemy, level: Level, column?: number) {
  if (enemy.kicked) return;
  if (enemy.stun > 0) {
    enemy.stun = 0;
    delete enemy.slowed;
    enrage(enemy, level);
  } else {
    enemy.stun = 501;
    enemy.vy = -level.physics.springJump * SIXTEENTH;
    const delta = column === undefined ? 0 : enemy.x - 16 - column * TILE_WIDTH;
    enemy.vx = delta > 8 ? 4 : delta < -8 ? -4 : 0;
    enemy.grounded = false;
  }
}

export function bonkPests(
  world: World,
  level: Level,
  column: number,
  row: number,
  blast: boolean,
) {
  for (const enemy of world.enemies) {
    if (enemy.ruler) {
      bonkRuler(enemy, column, row, blast);
      continue;
    }
    if (
      !enemy.grounded ||
      (!blast &&
        (Math.abs(enemy.y - row * TILE_HEIGHT) > 2 ||
          Math.abs(enemy.x - (column + 0.5) * TILE_WIDTH) > TILE_WIDTH))
    )
      continue;
    if (blast && enemy.id >= 1000) enemy.hp = 0;
    else toggleStun(enemy, level, blast ? undefined : column);
  }
}

export function revealPest(
  world: World,
  level: Level,
  {
    column,
    row,
    index,
    code,
  }: { column: number; row: number; index: number; code: number },
) {
  if (level.boss || world.enemies.filter((e) => !e.kicked).length > 7) return;
  const speed = level.pests[Math.floor(world.nextPest / 2)]?.speed ?? 12;
  const facing: Facing = speed < 0 ? -1 : 1;
  world.enemies.push({
    id: 1000 + index,
    type: code === 27 ? 66 : 74,
    x: (column + 0.5) * TILE_WIDTH,
    y: row * TILE_HEIGHT,
    vx: facing * Math.max(12, Math.abs(speed) + 8) * SIXTEENTH,
    vy: -level.physics.springJump * SIXTEENTH,
    facing,
    grounded: false,
    hp: 1,
    stun: 0,
    anger: 0,
    kicked: false,
    phase: 0,
    variation: 0,
  });
}

export function spawnPest(world: World, level: Level) {
  const id = world.nextPest,
    spec = level.pests[id];
  if (
    !spec ||
    world.tick <= world.nextSpawnAt ||
    world.enemies.filter((e) => !e.kicked).length >= 7
  )
    return;
  const facing: Facing = spec.speed < 0 ? -1 : 1;
  const origin = facing === 1 ? spec.left : spec.right;
  world.enemies.push({
    id,
    type: spec.type,
    x: origin.x + 16,
    y: origin.y + ENEMY_HEIGHT,
    vx: spec.speed * SIXTEENTH,
    vy: 0,
    grounded: false,
    facing,
    anger: 0,
    stun: 0,
    hp: 1,
    kicked: false,
    phase: 0,
    variation: 0,
  });
  world.nextPest++;
  world.nextSpawnAt = world.tick + (level.pests[world.nextPest]?.spacing ?? 0);
}

function trackPlayer(level: Level, e: Enemy, prey: Player, tracks: boolean) {
  // SpecialEnemy nudges a slow demon in its old heading before reassessing the target.
  if (Math.abs(e.vx) < 1) e.vx += e.facing * 2 * SIXTEENTH;
  const delta = prey.x - e.x;
  if (tracks || (e.y < prey.y && Math.abs(delta) < 80)) {
    const toward: Facing = prey.x - 24 < e.x - 16 ? -1 : 1;
    e.facing = tracks ? toward : toward === 1 ? -1 : 1;
    const spec = level.pests[e.id]!;
    const cap = e.slowed
      ? 6
      : 2 * (Math.abs(spec.speed) + Math.abs(spec.temper) - 1);
    if (e.facing * e.vx < (16 + cap) * SIXTEENTH)
      e.vx += e.facing * 8 * SIXTEENTH;
  } else if (Math.abs(e.vx) < 20 * SIXTEENTH) e.vx += e.facing * 4 * SIXTEENTH;
}

function springJump(level: Level, e: Enemy, speed: number) {
  e.vx = 0;
  if (e.phase >= 10) {
    e.vy = -level.physics.springJump * SIXTEENTH;
    e.vx = e.facing * speed;
    e.phase = 0;
    e.grounded = false;
  }
}

function varyPace(world: World, e: Enemy, speed: number) {
  if (e.phase % 30 === 1) e.variation = random(world) % 16;
  const targetSpeed = speed + (20 + 2 * e.variation) * SIXTEENTH;
  const next = Math.abs(e.vx) + (Math.abs(e.vx) >= targetSpeed ? -0.25 : 0.25);
  e.vx = e.facing * Math.max(0, next);
}

function prepareLeap(
  world: World,
  level: Level,
  e: Enemy,
  speed: number,
  target: Player | undefined,
) {
  if (e.type === 52 && target) e.facing = target.x < e.x ? -1 : 1;
  if (e.phase < 105) return;
  e.variation = e.type === 56 ? random(world) % 32 : 0;
  e.vy = -Math.floor((level.physics.springJump + e.variation) / 2) * SIXTEENTH;
  e.vx =
    e.facing * (e.type === 52 ? 2 * speed : speed + e.variation * SIXTEENTH);
  e.phase = 0;
  e.grounded = false;
}

function advancePhase(e: Enemy, speed: number) {
  const phaseStep =
    e.type === 52
      ? Math.max(6, Math.floor(Math.abs(speed) * 8))
      : e.type === 56
        ? 16
        : 1;
  e.phase = (e.phase + phaseStep) % 65536;
}

function targetsPlayer(world: World, e: Enemy) {
  const active = world.players.filter((p) => p.lives && p.respawn === "active");
  const prey = active[e.id % Math.max(1, active.length)];
  const tracks = !!prey && e.y >= prey.y && e.y <= 410;
  return { prey, tracks };
}

function waitsForGround(e: Enemy) {
  return !e.grounded && (e.type === 23 || e.type === 52 || e.type === 56);
}

/** Species-specific brains from SpecialEnemy; phase and individual variation
 * live in the checkpoint so an input rollback cannot reroll an attack. */
function pestMotion(world: World, level: Level, e: Enemy, speed: number) {
  if (e.stun) {
    if (e.grounded) e.vx = 0;
    return;
  }
  if (waitsForGround(e)) return;
  const { prey, tracks } = targetsPlayer(world, e);
  advancePhase(e, speed);
  if (e.type === 19 && prey) return trackPlayer(level, e, prey, tracks);
  if (e.type === 23) return springJump(level, e, speed);
  if (e.type === 27) return varyPace(world, e, speed);
  if (e.type === 52 || e.type === 56)
    return prepareLeap(world, level, e, speed, tracks ? prey : undefined);
  if (e.id < 1000) e.vx = e.facing * speed;
}

function wrapPest(level: Level, enemy: Enemy) {
  const spec = level.pests[enemy.id];
  if (enemy.x - 16 < -24 || enemy.x - 16 > 639) {
    const left = enemy.x < 0;
    if (enemy.id >= 1000 && enemy.y - ENEMY_HEIGHT > 370) {
      enemy.hp = 0;
      return;
    }
    if (spec && enemy.y - ENEMY_HEIGHT > 302) {
      delete enemy.slowed;
      enrage(enemy, level);
      enemy.facing = left ? 1 : -1;
      const entry = left ? spec.left : spec.right;
      enemy.x = entry.x + 16;
      enemy.y = entry.y + ENEMY_HEIGHT;
      enemy.grounded = false;
      enemy.vy = 0;
      enemy.vx =
        enemy.facing *
        (Math.abs(spec.speed) + enemy.anger * spec.temper) *
        SIXTEENTH;
    } else enemy.x = (left ? 639 : -20) + 16;
  }
  if (enemy.y > HEIGHT + ENEMY_HEIGHT) {
    enemy.hp = 0;
    return;
  }
}

function recoverFromStun(level: Level, enemy: Enemy) {
  if (enemy.stun) {
    enemy.stun--;
    if (!enemy.stun) {
      delete enemy.slowed;
      enrage(enemy, level);
    }
  }
}

export function stepPest(world: World, level: Level, enemy: Enemy) {
  const spec = level.pests[enemy.id];
  if (enemy.kicked) {
    enemy.x += enemy.vx;
    enemy.y += enemy.vy;
    if (enemy.vy < 15) enemy.vy += level.physics.gravity * SIXTEENTH;
    return;
  }
  if (enemy.hp === 0) return;
  recoverFromStun(level, enemy);
  const speed = enemy.slowed
    ? 6 * SIXTEENTH
    : (Math.abs(spec?.speed ?? 24) + enemy.anger * (spec?.temper ?? 5)) *
      SIXTEENTH;
  if (walk(world, level, enemy, ENEMY_RADIUS, ENEMY_HEIGHT))
    enemy.facing = enemy.facing === 1 ? -1 : 1;
  enemy.y += enemy.vy;
  floorMotion(world, level, enemy, ENEMY_RADIUS);
  pestMotion(world, level, enemy, speed);
  wrapPest(level, enemy);
}
