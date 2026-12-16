// SPDX-License-Identifier: GPL-2.0-or-later
// Adapted in 2026 from Ronny Wester's C-Dogs. See REFERENCE.md and COPYING.
import { SUBPIXELS } from "../fixed.js";
import { detonate } from "./creation.js";
export { burst, fireWeapon, type Burst } from "./creation.js";
import type { Effect, ShotKind } from "./shot-checkpoint.js";
export { WEAPON_COUNT } from "./profiles.js";
export { isShot, isCheckpointShot } from "./shot-checkpoint.js";

export const MAX_SHOTS = 2048;

export interface Shot {
  weapon: number;
  owner: string;
  kind: ShotKind;
  /** Ground position and velocity, in exact multiples of 1/256 map pixel. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** Visual height and vertical velocity in the source sprite's native units. */
  z: number;
  dz: number;
  age: number;
  range: number;
  power: number;
  radiusX: number;
  radiusY: number;
  frame: number;
  always: boolean;
  special: Effect;
}
export interface ShotEnvironment {
  random(): number;
  wall(x: number, y: number): boolean;
  hit(shot: Shot, x: number, y: number): boolean;
  /** Any character in the centered 3x3 tile neighborhood. */
  nearActor(x: number, y: number): boolean;
}
const fuses = new Map<ShotKind, "atRange" | "pastRange">([
  ["dynamite", "atRange"],
  ["triggeredMine", "atRange"],
  ["grenade", "pastRange"],
  ["molotov", "pastRange"],
]);

function advancePosition(s: Shot, x: number, y: number): true {
  s.x = x;
  s.y = y;
  return true;
}

type WallProbe = (x: number, y: number) => boolean;

function moveLob(s: Shot, x: number, y: number, wall: WallProbe): boolean {
  s.z += s.dz;
  if (s.kind === "molotov") {
    if (s.z <= 0 || wall(x, y)) return false;
    s.dz--;
    return advancePosition(s, x, y);
  }
  if (s.z <= 0) {
    s.z = 0;
    s.dz = Math.trunc(-s.dz / 2);
  } else s.dz--;
  if (!wall(x, y)) {
    s.x = x;
    s.y = y;
  } else if (!wall(s.x, y)) {
    s.y = y;
    s.dx = -s.dx;
  } else if (!wall(x, s.y)) {
    s.x = x;
    s.dy = -s.dy;
  } else {
    s.dx = -s.dx;
    s.dy = -s.dy;
  }
  return true;
}

function moveCloud(
  s: Shot,
  { x, y }: { x: number; y: number },
  env: ShotEnvironment,
  wall: WallProbe,
  hit: () => boolean,
): boolean {
  if ((s.age & 3) === 0) s.frame = env.random() & 3;
  if (s.kind === "flame") {
    if (hit()) {
      s.age = s.range;
      return advancePosition(s, x, y);
    }
    if (wall(x, y)) return false;
  } else {
    if (s.kind === "firePatch") {
      s.z += Math.trunc(s.dz / 2);
      if (s.z <= 0) s.z = 0;
      else s.dz--;
    }
    s.dx -= (Math.sign(s.dx) * 4) / SUBPIXELS;
    s.dy -= (Math.sign(s.dy) * 3) / SUBPIXELS;
    hit();
    if (wall(x, y)) return true;
  }
  return advancePosition(s, x, y);
}

/** A defined result finishes this tick. Otherwise the object still needs movement. */
function updateLifetime(
  s: Shot,
  env: ShotEnvironment,
  spawn: (shots: Shot[]) => void,
) {
  const fuse = fuses.get(s.kind);
  if (fuse) {
    const expired = fuse === "atRange" ? !(s.age < s.range) : s.age > s.range;
    if (expired) {
      spawn(detonate(s, env.random));
      return false;
    }
    if (fuse === "atRange") return true;
  } else if (s.kind !== "mine" && s.kind !== "armedMine" && s.age > s.range) {
    return false;
  }

  return undefined;
}

function updateMine(s: Shot, env: ShotEnvironment) {
  if (s.kind === "mine") {
    if (s.age >= s.range) s.kind = "armedMine";
  } else if ((s.age & 3) === 0 && env.nearActor(s.x, s.y)) {
    s.kind = "triggeredMine";
    s.age = 0;
    s.range = 5;
  }
  return true;
}

function moveStraight(
  s: Shot,
  { x, y }: { x: number; y: number },
  env: ShotEnvironment,
  wall: WallProbe,
  hit: () => boolean,
) {
  const brown = s.kind === "brown";
  if (hit() || wall(x, y)) {
    s.kind = "spark";
    s.age = 0;
    s.range = 0;
  } else advancePosition(s, x, y);
  if (brown) {
    s.dx += ((env.random() % 3) - 1) / 2;
    s.dy += ((env.random() % 3) - 1) / 2;
  }
  return true;
}

function update(
  s: Shot,
  env: ShotEnvironment,
  spawn: (shots: Shot[]) => void,
): boolean {
  s.age++;
  const x = s.x + s.dx,
    y = s.y + s.dy;
  // DOS checks collision at the integer part while retaining full position in the object.
  const wall = (px: number, py: number) =>
    env.wall(Math.floor(px), Math.floor(py));
  const hit = () => env.hit(s, Math.floor(x), Math.floor(y));
  const done = updateLifetime(s, env, spawn);
  if (done !== undefined) return done;
  switch (s.kind) {
    case "mine":
    case "armedMine":
      return updateMine(s, env);
    case "grenade":
    case "molotov":
      if (moveLob(s, x, y, wall)) return true;
      spawn(detonate(s, env.random));
      return false;
    case "gas":
    case "firePatch":
    case "flame":
      return moveCloud(s, { x, y }, env, wall, hit);
    case "fireball":
      if (s.age < 0) return true;
      s.z += s.dz;
      s.dz--;
      hit();
      if (wall(x, y)) return false;
      return advancePosition(s, x, y);
    case "spark":
      return false;
    default:
      return moveStraight(s, { x, y }, env, wall, hit);
  }
}

/** Step one original mobile-object update. Spawned bursts first move on the following update. */
export function advanceShots(
  shots: readonly Shot[],
  env: ShotEnvironment,
): Shot[] {
  const spawned: Shot[] = [];
  const surviving: Shot[] = [];
  let sweep = false;
  for (const current of shots) {
    const s = { ...current };
    if (update(s, env, (batch) => spawned.unshift(...batch))) surviving.push(s);
    else sweep = true;
  }
  const result = spawned.concat(
    sweep ? surviving.filter((s) => s.range !== 0) : surviving,
  );
  return result.slice(0, MAX_SHOTS);
}
