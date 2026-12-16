import { OUTER_MS } from "./classic-clock.js";
import { CLASSIC_PROJECTILES, CLASSIC_WEAPONS } from "./catalog.js";
import {
  MAX_CLASSIC_PROJECTILES,
  type ClassicProjectileState,
  type PreparedShot,
} from "./combat-types.js";
import { FIXED_RANDOM } from "./random.js";
import {
  keys,
  record,
  integer,
  native,
  positiveNative,
  clock,
  memberId,
  descriptorId,
  weaponId,
  motion,
} from "./checkpoint-fields.js";

export const PROJECTILE_KEYS = [
  "id",
  "slot",
  "descriptorId",
  "owner",
  "weaponId",
  "x",
  "y",
  "vx",
  "vy",
  "oldX",
  "oldY",
  "life",
  "extra",
  "randomIndex",
  "timeVarRandom",
  "spawnTimeMs",
  "lastSimulationMs",
  "ignoreOwnerBeforeMs",
  "wallShootTime",
  "lastTrailMs",
  "rotation",
  "frame",
  "frameDelta",
  "firstBounce",
  "minCheck",
  "maxCheck",
  "avgCheck",
  "checkSpeedLen",
  "collisionSide",
  "used",
] as const;
const MAX_TRAIL_DELAY_MS = Math.max(
  0,
  ...CLASSIC_PROJECTILES.map((projectile) => projectile.trail?.delayMs ?? 0),
);
const FIXED_RANDOM_VALUES = new Set(FIXED_RANDOM);
const WEAPON_PROJECTILES = CLASSIC_WEAPONS.map((weapon) => {
  const reachable = new Set<number>();
  const visit = (id: number) => {
    if (reachable.has(id)) return;
    reachable.add(id);
    const descriptor = CLASSIC_PROJECTILES[id]!;
    if (descriptor.spawn) visit(descriptor.spawn.projectileId);
    if (descriptor.trail) visit(descriptor.trail.projectileId);
  };
  if (weapon.type === "projectile") visit(weapon.projectileId);
  return reachable;
});

function projectileOrigin(fields: Record<string, unknown>) {
  const {
    id,
    slot,
    descriptorId: descriptor,
    owner,
    weaponId: weapon,
  } = fields;
  if (
    !integer(id, 1) ||
    !integer(slot, 0, MAX_CLASSIC_PROJECTILES - 1) ||
    !descriptorId(descriptor) ||
    !memberId(owner) ||
    !weaponId(weapon) ||
    !WEAPON_PROJECTILES[weapon]?.has(descriptor)
  )
    return;
  return { id, slot, descriptorId: descriptor, owner, weaponId: weapon };
}

function projectileTime(fields: Record<string, unknown>, elapsedMs: number) {
  const {
    spawnTimeMs,
    lastSimulationMs,
    ignoreOwnerBeforeMs,
    wallShootTime,
    lastTrailMs,
  } = fields;
  if (
    !clock(spawnTimeMs) ||
    !clock(lastSimulationMs) ||
    spawnTimeMs > lastSimulationMs ||
    // Native 100 Hz outer frames, delayed shoot delivery and 11 ms client ticks have separate clocks.
    // Keep their bounded phase lag without allowing a peer to request unbounded projectile catch-up.
    lastSimulationMs > elapsedMs ||
    elapsedMs - lastSimulationMs > 32 ||
    !clock(ignoreOwnerBeforeMs) ||
    ignoreOwnerBeforeMs > elapsedMs + 100 ||
    !native(wallShootTime) ||
    wallShootTime < 0 ||
    wallShootTime > 0.013 ||
    !clock(lastTrailMs) ||
    lastTrailMs > elapsedMs + MAX_TRAIL_DELAY_MS
  )
    return;
  return {
    spawnTimeMs,
    lastSimulationMs,
    ignoreOwnerBeforeMs,
    wallShootTime,
    lastTrailMs,
  };
}

function projectileLifetime(raw: Record<string, unknown>) {
  const { life, extra, randomIndex, timeVarRandom } = raw;
  if (
    !positiveNative(life) ||
    !positiveNative(extra) ||
    !integer(randomIndex, 0, 254) ||
    !native(timeVarRandom) ||
    timeVarRandom < -1 ||
    timeVarRandom > 1 ||
    !FIXED_RANDOM_VALUES.has(timeVarRandom)
  )
    return;
  return { life, extra, randomIndex, timeVarRandom } as const;
}

function projectileAnimation(raw: Record<string, unknown>) {
  const { rotation, frame, frameDelta, firstBounce } = raw;
  if (
    !native(rotation) ||
    rotation < 0 ||
    rotation > 360 ||
    !positiveNative(frame) ||
    typeof frameDelta !== "boolean" ||
    typeof firstBounce !== "boolean"
  )
    return;
  return { rotation, frame, frameDelta, firstBounce } as const;
}

function projectileCollision(raw: Record<string, unknown>) {
  const { minCheck, maxCheck, avgCheck, checkSpeedLen, collisionSide, used } =
    raw;
  if (
    !integer(minCheck, 0, 11) ||
    !integer(maxCheck, 2, 11) ||
    !integer(avgCheck, 2, 11) ||
    !integer(checkSpeedLen) ||
    !integer(collisionSide, 0, 15) ||
    used !== true
  )
    return;
  return {
    minCheck,
    maxCheck,
    avgCheck,
    checkSpeedLen,
    collisionSide,
    used,
  } as const;
}

export function projectile(
  raw: unknown,
  elapsedMs: number,
): ClassicProjectileState | undefined {
  // Repeating native property names for all 3000 pool slots wastes most of the recovery budget.
  // Field order is fixed by this game's rules version; malformed/missing tuple fields never default.
  if (!Array.isArray(raw) || raw.length !== PROJECTILE_KEYS.length) return;
  const fields: Record<string, unknown> = Object.fromEntries(
    PROJECTILE_KEYS.map((key, index) => [key, raw[index]]),
  );
  const { oldX, oldY } = fields;
  const origin = projectileOrigin(fields),
    velocity = motion(fields);
  const lifetime = projectileLifetime(fields),
    timing = projectileTime(fields, elapsedMs);
  const animation = projectileAnimation(fields),
    collision = projectileCollision(fields);
  if (
    !origin ||
    !velocity ||
    !native(oldX) ||
    !native(oldY) ||
    !lifetime ||
    !timing ||
    !animation ||
    !collision
  )
    return;
  return {
    ...origin,
    ...velocity,
    oldX,
    oldY,
    ...lifetime,
    ...timing,
    ...animation,
    ...collision,
  };
}

export function pendingShot(
  raw: unknown,
  elapsedMs: number,
): PreparedShot | undefined {
  if (
    !record(raw) ||
    !keys(raw, [
      "owner",
      "weaponId",
      "angle",
      "x",
      "y",
      "vx",
      "vy",
      "randomIndex",
      "spawnTimeMs",
    ])
  )
    return;
  const {
    owner,
    weaponId: weapon,
    angle,
    x,
    y,
    vx,
    vy,
    randomIndex,
    spawnTimeMs,
  } = raw;
  if (
    !memberId(owner) ||
    !weaponId(weapon) ||
    !integer(angle, 0, 359) ||
    !native(x) ||
    !native(y) ||
    !native(vx) ||
    !native(vy) ||
    !integer(randomIndex, 0, 255) ||
    elapsedMs < OUTER_MS ||
    spawnTimeMs !== elapsedMs - OUTER_MS
  )
    return;
  return {
    owner,
    weaponId: weapon,
    angle,
    x,
    y,
    vx,
    vy,
    randomIndex,
    spawnTimeMs,
  };
}
