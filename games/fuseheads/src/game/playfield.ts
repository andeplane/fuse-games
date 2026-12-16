import {
  COLUMNS,
  TILE_HEIGHT,
  TILE_WIDTH,
  ROWS,
  tileAt,
  type FuseLevel as Level,
} from "../levels/index.js";
import type { World } from "./world.js";

export type Facing = -1 | 1;

export const WIDTH = 640;
export const HEIGHT = 480;
export const PLAYER_HEIGHT = 48;
export const PLAYER_RADIUS = 12;
export const ENEMY_HEIGHT = 32;
export const ENEMY_RADIUS = 12;
export const SIXTEENTH = 1 / 16;

/** Pixel coordinates on the 640 × 480 board, anchored at the middle of the feet.
 * All movement uses binary-exact sixteenths of a pixel per reference update. */
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: Facing;
  grounded: boolean;
}

export function tile(world: World, level: Level, col: number, row: number) {
  if (col < 0 || col >= COLUMNS || row < 0 || row >= ROWS) return 0;
  const index = row * COLUMNS + col;
  if (world.moved.includes(index)) return 8;
  const code = tileAt(level, col, row);
  if (world.broken.includes(index)) return 0;
  if (world.revealed.includes(index)) return 3;
  const above = code === 1 ? tileAt(level, col, row - 1) : 0;
  if (code === 50 || code === 51 || above === 50 || above === 51)
    return world.tnt === 0 ? 0 : code === 1 ? above : code;
  return code;
}
export function solid(code: number) {
  return code > 1;
}
export function floorTile(world: World, level: Level, x: number, y: number) {
  return tile(
    world,
    level,
    Math.floor(x / TILE_WIDTH),
    Math.floor(y / TILE_HEIGHT),
  );
}
function supported(world: World, level: Level, b: Body, radius: number) {
  return (
    solid(floorTile(world, level, b.x - radius, b.y)) ||
    solid(floorTile(world, level, b.x + radius - SIXTEENTH, b.y))
  );
}
export function random(w: World) {
  w.rng = (Math.imul(w.rng, 1664525) + 1013904223) >>> 0;
  return w.rng;
}

export function shiftBlock(
  world: World,
  level: Level,
  col: number,
  row: number,
  dy: number,
) {
  const target = row + dy;
  if (target < 0 || target > 25 || solid(tile(world, level, col, target)))
    return;
  const index = row * COLUMNS + col;
  world.moved = world.moved.filter((cell) => cell !== index);
  if (!world.broken.includes(index)) world.broken.push(index);
  world.moved.push(target * COLUMNS + col);
}

/** A swept side edge resolves solid walls, then the seam opens onto the opposite side. */
export function walk(
  world: World,
  level: Level,
  b: Body,
  radius: number,
  height: number,
) {
  if (!b.vx) return false;
  const direction = Math.sign(b.vx);
  const edge = direction * (radius - SIXTEENTH);
  const start = Math.floor((b.x + edge) / TILE_WIDTH);
  const end = Math.floor((b.x + b.vx + edge) / TILE_WIDTH);
  if (start !== end) {
    const top = Math.floor((b.y - height + 2) / TILE_HEIGHT);
    const bottom = Math.floor((b.y - 2) / TILE_HEIGHT);
    for (let row = top; row <= bottom; row++) {
      if (!solid(tile(world, level, end, row))) continue;
      b.x =
        direction > 0
          ? end * TILE_WIDTH - radius
          : (end + 1) * TILE_WIDTH + radius;
      b.vx = 0;
      return true;
    }
  }
  b.x += b.vx;
  return false;
}
export function floorMotion(
  world: World,
  level: Level,
  b: Body,
  radius: number,
) {
  if (b.vy >= 0 && supported(world, level, b, radius)) {
    b.y = Math.floor(b.y / TILE_HEIGHT) * TILE_HEIGHT;
    b.vy = 0;
    b.grounded = true;
  } else {
    b.grounded = false;
    if (b.vy < 15) b.vy += level.physics.gravity * SIXTEENTH;
  }
}
