/* Altered Classic port of OpenLieroX CWormBot.cpp:1776–2633,2695–2809,
 * CProjectile.cpp:173–226 and MathLib.cpp:204–222.
 * Pinned 0a20c6d0a10ed63b28a15f05c771913c294efbf6. LGPL.
 * Jason Boettcher, Dark Charlie, Albert Zeyer and contributors.
 */
import { CLASSIC_PROJECTILES, weaponById } from "./catalog.js";
import { aiNow, type NativeAiFrame } from "./ai-state.js";
import { aiTargetPosition } from "./ai-targeting.js";
import { checkOnGround } from "./physics.js";
import { sub } from "./physics-types.js";
import { randomInt } from "./random.js";
import { len, len2, minus, traceWorm, type AiPoint } from "./ai-geometry.js";

export const aiRopeAttached = (frame: NativeAiFrame): boolean =>
  frame.worm.rope?.state === "terrain" || frame.worm.rope?.state === "worm";
export const currentWeapon = (frame: NativeAiFrame) =>
  weaponById(frame.worm.slots[frame.worm.weapon]!.weaponId);

type WeaponPreference = readonly [slot: number, rope?: "absent" | "detached"];
const CLOSE_100LT: readonly WeaponPreference[] = [
  [0],
  [4],
  [3],
  [2, "detached"],
];
const MIDDLE_100LT: readonly WeaponPreference[] = [
  [4],
  [2, "absent"],
  [0],
  [3, "detached"],
];
const FAR_100LT: readonly WeaponPreference[] = [
  [3, "detached"],
  [0],
  [4],
  [2, "absent"],
];
const WEAPON_CHANGE_DELAY_MS = [500, 300, 200, 120];

export function findAiClearingWeapon(frame: NativeAiFrame): number {
  const ignoreSelfHit = !frame.world.settings.selfInjure;
  for (const [index, slot] of frame.worm.slots.entries()) {
    const weapon = weaponById(slot.weaponId);
    if (weapon?.type !== "projectile") continue;
    const projectile = CLASSIC_PROJECTILES[weapon.projectileId]!;
    if (
      !ignoreSelfHit &&
      weapon.speed < 100 &&
      (!projectile.customGravity || projectile.gravity! > 30)
    )
      continue;
    if (/dirt|napalm|grenade|nuke|mine/.test(weapon.name.toLowerCase()))
      continue;
    if (
      projectile.hit.type !== 5 &&
      projectile.hit.type !== 6 &&
      projectile.hit.type !== 0 &&
      !slot.reloading
    )
      return index;
  }
  // Native fallback deliberately does not check a beam's Reloading flag.
  return frame.worm.slots.findIndex(
    (slot) => weaponById(slot.weaponId)?.type === "beam",
  );
}

function preferredSlot(frame: NativeAiFrame, d: number) {
  const { worm, controls } = frame;
  const preference =
    d < 50 ? CLOSE_100LT : d > 300 ? FAR_100LT : d > 50 ? MIDDLE_100LT : [];
  for (const [slot, rope] of preference) {
    if (worm.slots[slot]!.reloading) continue;
    if (rope === "absent" && worm.rope) continue;
    if (rope === "detached" && aiRopeAttached(frame)) continue;
    if (rope) controls.move = false;
    return slot;
  }
  return undefined;
}

function select100lt(frame: NativeAiFrame, target: AiPoint, direct: boolean) {
  const { worm, world, ai, controls } = frame;
  const difference = minus(worm, target),
    d = len(difference);
  if (
    worm.y <= target.y &&
    len2(difference) < 10000 &&
    traceWorm(frame.terrain, target, worm).clear &&
    !worm.slots[1]!.reloading
  ) {
    const enemy = world.worms.find((entry) => entry.id === ai.targetWormId);
    if (enemy && checkOnGround(enemy, frame.physicsTerrain)) return 1;
  }
  if (d < 50 && !direct) {
    controls.jump = true;
    return -1;
  }
  return direct ? preferredSlot(frame, d) : undefined;
}

function readySlots({ worm, world }: NativeAiFrame) {
  const find = (
    predicate: (weapon: NonNullable<ReturnType<typeof weaponById>>) => boolean,
  ) =>
    worm.slots.findIndex((slot) => {
      const weapon = weaponById(slot.weaponId);
      return !slot.reloading && !!weapon && predicate(weapon);
    });
  const beam = () => find((weapon) => weapon.type === "beam");
  const projectile = () =>
    find(
      (weapon) =>
        weapon.type === "projectile" &&
        ![5, 6].includes(CLASSIC_PROJECTILES[weapon.projectileId]!.hit.type),
    );
  const randomReady = (): number => {
    for (let i = 0; i < worm.slots.length; i++) {
      const index = randomInt(world, worm.slots.length - 1),
        slot = worm.slots[index]!;
      if (!slot.reloading && weaponById(slot.weaponId)) return index;
    }
    return -1;
  };
  return { find, beam, projectile, randomReady };
}

function bottomSlot(
  frame: NativeAiFrame,
  target: AiPoint,
  distance: number,
  find: ReturnType<typeof readySlots>["find"],
) {
  if (target.y > frame.terrain.height - 50 && distance < 200) {
    const slot = find(
      (weapon) =>
        weapon.type === "projectile" &&
        CLASSIC_PROJECTILES[weapon.projectileId]!.hit.type === 1,
    );
    if (slot >= 0) return slot;
  }
  return undefined;
}

function fallbackSlot(
  frame: NativeAiFrame,
  target: AiPoint,
  {
    distance,
    direct,
    traceFraction,
  }: { distance: number; direct: boolean; traceFraction: number },
) {
  const { worm } = frame;
  const { find, beam, projectile, randomReady } = readySlots(frame);
  const nearBottom = bottomSlot(frame, target, distance, find);
  if (nearBottom !== undefined) return nearBottom;
  let beamSlot: number | undefined;
  if (direct) {
    // The native <100 and <150 blocks both prefer a beam over a projectile.
    if (distance < 150) {
      beamSlot = beam();
      if (beamSlot >= 0) return beamSlot;
    }
    const p = projectile();
    if (p >= 0) return p;
    beamSlot ??= beam();
    if (beamSlot >= 0) return beamSlot;
    const r = randomReady();
    if (r >= 0) return r;
  }
  // AI_CheckFreeCells is an unconditional true in this pinned source.
  if (
    distance > 190 &&
    worm.health > 25 &&
    traceFraction > 0.5 &&
    sub(target.y, 20) > worm.y
  ) {
    const slot = find(
      (weapon) =>
        weapon.type === "projectile" &&
        [0, 1].includes(CLASSIC_PROJECTILES[weapon.projectileId]!.hit.type),
    );
    if (slot >= 0) return slot;
  }
  const b = beamSlot ?? beam();
  if (b >= 0) return b;
  const r = randomReady();
  if (r >= 0) return r;
  return find(() => true);
}

export function chooseAiWeapon(
  frame: NativeAiFrame,
  distance: number,
  direct: boolean,
  traceFraction: number,
): number {
  const { worm, ai } = frame;
  const delay = WEAPON_CHANGE_DELAY_MS[ai.difficulty]!;
  if (aiNow(frame) - ai.lastWeaponChangeMs <= delay) return worm.weapon;
  ai.lastWeaponChangeMs = aiNow(frame);
  if (ai.gameType === "rifles")
    return worm.slots.findIndex((slot) => !slot.reloading);
  const target = aiTargetPosition(frame);
  if (ai.gameType === "100lt") {
    const slot = select100lt(frame, target, direct);
    if (slot !== undefined) return slot;
  }
  return fallbackSlot(frame, target, { distance, direct, traceFraction });
}
