import {
  TILE_HEIGHT,
  TILE_WIDTH,
  tileAt,
  type FuseLevel,
} from "../levels/index.js";
import type { Enemy, Player, World } from "./world.js";
import type { RulerState } from "./rulers.js";

export type Shot = {
  kind: "rat" | "fire";
  slot: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
};

export const live = (p: Player) => p.lives > 0 && p.respawn === "active";

export function solid(level: FuseLevel, col: number, row: number) {
  return tileAt(level, col, row) > 1;
}

export function fall(
  body: Pick<Enemy, "x" | "y" | "vy">,
  level: FuseLevel,
  radius: number,
) {
  body.vy = Math.min(15, body.vy + level.physics.gravity / 16);
  const next = body.y + body.vy;
  if (body.vy >= 0) {
    for (
      let row = Math.ceil(body.y / TILE_HEIGHT);
      row <= Math.floor(next / TILE_HEIGHT);
      row++
    ) {
      for (
        let col = Math.floor((body.x - radius) / TILE_WIDTH);
        col <= Math.floor((body.x + radius) / TILE_WIDTH);
        col++
      ) {
        if (!solid(level, col, row)) continue;
        body.vy = 0;
        body.y = row * TILE_HEIGHT;
        return true;
      }
    }
  }
  body.y = next;
  return false;
}

export function nearest(world: World, { x, y }: Pick<Enemy, "x" | "y">) {
  let best: Player | undefined,
    distance = Infinity;
  for (const p of world.players) {
    const d = Math.abs(p.x - x) + Math.abs(p.y - y);
    if (live(p) && d < distance) {
      best = p;
      distance = d;
    }
  }
  return best;
}

export function spawnShot(
  state: RulerState,
  { kind, slot, x, y, vx }: Omit<Shot, "vy" | "age">,
) {
  if (!state.shots.some((s) => s.slot === slot))
    state.shots.push({ kind, slot, x, y, vx, vy: 0, age: 0 });
}

function guideFire(state: RulerState, s: Shot, target: Player) {
  s.x += s.vx;
  s.y += s.vy;
  if (++state.guidance > 8) {
    state.guidance = 0;
    const change = (s.slot === 0 ? 24 : 36) / 16,
      cap = (s.slot === 0 ? 90 : 135) / 16;
    // Check the old speed before adding, just as FireControl does. It can overshoot by one increment.
    const steer = (speed: number, dir: number) =>
      dir * speed < cap ? speed + dir * change : speed;
    s.vx = steer(s.vx, target.x >= s.x ? 1 : -1);
    s.vy = steer(s.vy, target.y - 24 >= s.y ? 1 : -1);
  }
}

/** FireControl compares a shared counter against 8, then steers each axis in sixteenths of a pixel. */
export function moveShots(
  world: World,
  level: FuseLevel,
  state: RulerState,
  hit: (p: Player) => void,
) {
  state.shots = state.shots.filter((s) => {
    const target = nearest(world, s);
    s.age++;
    if (s.kind === "fire") {
      if (!target) return false;
      guideFire(state, s, target);
    } else {
      s.x += s.vx;
      fall(s, level, 8);
    }
    for (const p of world.players) {
      if (live(p) && Math.abs(p.x - s.x) < 19 && Math.abs(p.y - 24 - s.y) < 25)
        hit(p);
    }
    return s.age <= 250 && s.x >= -32 && s.x <= 672 && s.y >= -32 && s.y <= 480;
  });
}
