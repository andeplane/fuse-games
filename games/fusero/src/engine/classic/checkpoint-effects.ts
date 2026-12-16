import { CLASSIC_PROJECTILES, CLASSIC_WEAPONS } from "./catalog.js";
import type { CombatEffect } from "./combat-types.js";
import type { ClassicBonus } from "./match-types.js";
import {
  record,
  keys,
  integer,
  native,
  positiveNative,
  clock,
  memberId,
  weaponId,
  motion,
} from "./checkpoint-fields.js";

const EFFECT_KINDS = new Set<CombatEffect["kind"]>([
  "explosion",
  "muzzle",
  "beam",
  "smoke",
  "chemical-smoke",
  "doomsday",
]);
/** Only actual native UseSound samples may enter the presentation adapter, never peer-supplied paths or URLs. */
const CLASSIC_SOUNDS = new Set<string>();
for (const weapon of CLASSIC_WEAPONS) {
  if (weapon.type === "projectile" && weapon.useSound === 1 && weapon.sound)
    CLASSIC_SOUNDS.add(weapon.sound);
}
for (const projectile of CLASSIC_PROJECTILES) {
  for (const action of [
    projectile.hit,
    projectile.playerHit,
    projectile.timer,
    projectile.explode,
    projectile.touch,
  ])
    if (action?.useSound === 1 && action.sound)
      CLASSIC_SOUNDS.add(action.sound);
}

function validSound(sound: unknown, kind: unknown) {
  return (
    typeof sound === "string" &&
    CLASSIC_SOUNDS.has(sound) &&
    (kind === "muzzle" || kind === "explosion")
  );
}

function optionalEffectFields({
  endX,
  endY,
  owner,
  sound,
  kind,
}: Record<string, unknown>) {
  if (
    (endX !== undefined && !native(endX)) ||
    (endY !== undefined && !native(endY)) ||
    (endX === undefined) !== (endY === undefined) ||
    (owner !== undefined && !memberId(owner)) ||
    (sound !== undefined && !validSound(sound, kind))
  )
    return;
  return {
    ...(endX !== undefined && endY !== undefined ? { endX, endY } : {}),
    ...(typeof owner === "string" ? { owner } : {}),
    ...(typeof sound === "string" ? { sound } : {}),
  };
}

export function effect(raw: unknown): CombatEffect | undefined {
  if (
    !record(raw) ||
    !keys(
      raw,
      ["id", "kind", "x", "y", "radius", "lifeMs"],
      ["endX", "endY", "owner", "sound"],
    )
  )
    return;
  const { id, kind, x, y, radius, lifeMs } = raw;
  if (
    !integer(id, 1) ||
    typeof kind !== "string" ||
    !EFFECT_KINDS.has(kind as CombatEffect["kind"]) ||
    !native(x) ||
    !native(y) ||
    !positiveNative(radius) ||
    !integer(lifeMs, 0, 60_000)
  )
    return;
  const fields = optionalEffectFields(raw);
  if (!fields) return;
  return {
    id,
    kind: kind as CombatEffect["kind"],
    x,
    y,
    radius,
    lifeMs,
    ...fields,
  };
}

export function bonus(
  raw: unknown,
  elapsedMs: number,
): ClassicBonus | undefined {
  if (
    !record(raw) ||
    !keys(raw, [
      "id",
      "x",
      "y",
      "vx",
      "vy",
      "life",
      "flashTime",
      "type",
      "weaponId",
      "spawnedAtMs",
    ])
  )
    return;
  const { id, life, flashTime, type, weaponId: weapon, spawnedAtMs } = raw;
  const movement = motion(raw);
  if (
    !integer(id, 0, 31) ||
    !movement ||
    !positiveNative(life) ||
    !positiveNative(flashTime) ||
    flashTime > Math.fround(0.3) ||
    (type !== "health" && type !== "weapon") ||
    !(weaponId(weapon) || (type === "health" && weapon === -1)) ||
    !clock(spawnedAtMs) ||
    spawnedAtMs > elapsedMs
  )
    return;
  return {
    id,
    ...movement,
    life,
    flashTime,
    type,
    weaponId: weapon,
    spawnedAtMs,
  };
}
