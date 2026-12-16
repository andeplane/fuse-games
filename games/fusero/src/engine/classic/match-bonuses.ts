/**
 * Source-derived OpenLieroX Classic death-match rules; this is an altered TypeScript port.
 * Original code: Jason Boettcher, Dark Charlie, Albert Zeyer and OpenLieroX contributors.
 * OpenLieroX commit 0a20c6d0a10ed63b28a15f05c771913c294efbf6; code under LGPL.
 * See CGameMode.cpp, CServer_Game.cpp, CWorm.cpp, CGameObject.cpp and CMap.cpp.
 */
import { PHYSICS_MS } from "./classic-clock.js";
import {
  type BonusRecipient,
  type BonusState,
  type ClassicSettings,
  type MatchBonus,
  type MatchRandom,
  type SpawnTerrain,
} from "./match-types.js";
import type { PhysicsTerrainPort } from "./physics-types.js";

/** CMap::FindSpot accepts dirt; its half-open area check rejects rock at offsets -3..2 on both axes. */
export function findSpawnPoint(
  terrain: SpawnTerrain,
  random: MatchRandom,
): { x: number; y: number } {
  let position = { x: 0, y: 0 };
  for (let attempt = 0; attempt < 1_000; attempt++) {
    position = {
      x: Math.fround(Math.fround(random.nextFloat()) * terrain.width),
      y: Math.fround(Math.fround(random.nextFloat()) * terrain.height),
    };
    const x = Math.trunc(position.x),
      y = Math.trunc(position.y);
    let rock = false;
    for (let py = y - 3; py < y + 3 && !rock; py++)
      for (let px = x - 3; px < x + 3; px++)
        if (terrain.isRock(px, py)) {
          rock = true;
          break;
        }
    if (!rock) return position;
  }
  return position;
}

export const BONUS_FREQUENCY_MS = 30_000;
export const BONUS_LIFE_MS = 60_000;

/** Native server permits one spawn per frame after a missed interval; it does not backfill a burst. */
export function stepBonuses(
  state: BonusState,
  settings: ClassicSettings,
  terrain: SpawnTerrain,
  random: MatchRandom,
  availableWeaponIds: readonly number[],
  capacity = 32,
): MatchBonus | undefined {
  if (!settings.bonuses) return;
  state.bonuses = state.bonuses.filter(
    (bonus) => state.elapsedMs - bonus.spawnedAtMs <= BONUS_LIFE_MS,
  );
  if (state.elapsedMs <= state.nextBonusAtMs) return;
  state.nextBonusAtMs = state.elapsedMs + BONUS_FREQUENCY_MS;
  // SpawnBonus chooses a position and bonus kind before looking for a free slot.
  const position = findSpawnPoint(terrain, random);
  const type = random.nextInt(999) >= 500 ? "health" : "weapon";
  if (state.bonuses.length >= capacity) return;
  const weaponId = availableWeaponIds.length
    ? availableWeaponIds[random.nextInt(availableWeaponIds.length - 1)]!
    : -1;
  if (type === "weapon" && weaponId < 0) return;
  let id = 0;
  while (state.bonuses.some((bonus) => bonus.id === id)) id++;
  const bonus: MatchBonus = {
    ...position,
    id,
    type,
    weaponId,
    spawnedAtMs: state.elapsedMs,
    vx: 0,
    vy: 0,
    life: 0,
    flashTime: 0,
  };
  state.bonuses.push(bonus);
  return bonus;
}

/** Pickup overlap is an axis-aligned strict 7px check. A full-health worm leaves health bonuses untouched. */
export function collectBonus(
  worm: BonusRecipient,
  bonus: MatchBonus,
  random: MatchRandom,
): boolean {
  if (
    !worm.alive ||
    Math.abs(worm.x - bonus.x) >= 7 ||
    Math.abs(worm.y - bonus.y) >= 7
  )
    return false;
  if (bonus.type === "weapon") {
    const slot = worm.slots[worm.weapon];
    if (!slot) return false;
    // Native pickup resets charge/reloading, but does not reset the current slot's LastFire timer.
    slot.weaponId = bonus.weaponId;
    slot.charge = 1;
    slot.reloading = false;
    return true;
  }
  if (worm.health >= 100) return false;
  const healing = Math.min(random.nextInt(40) + 10, 100 - worm.health);
  worm.health = Math.fround(worm.health + healing);
  return true;
}

const BONUS_RADIUS = 2;
function moveBonus(bonus: MatchBonus, dt: number) {
  bonus.life = Math.fround(bonus.life + dt);
  if (bonus.life > 57) {
    bonus.flashTime = Math.fround(bonus.flashTime + dt);
    if (bonus.flashTime > Math.fround(0.3)) bonus.flashTime = 0;
  }
  bonus.vy = Math.fround(bonus.vy + Math.fround(80 * dt));
  bonus.x = Math.fround(bonus.x + Math.fround(bonus.vx * dt));
  bonus.y = Math.fround(bonus.y + Math.fround(bonus.vy * dt));
}
function stopBonus(bonus: MatchBonus, y: number) {
  bonus.vx = 0;
  bonus.vy = 0;
  bonus.y = y - BONUS_RADIUS;
}

function collideBonus(
  bonus: MatchBonus,
  terrain: PhysicsTerrainPort,
  infiniteMap: boolean,
) {
  const px = Math.trunc(bonus.x),
    py = Math.trunc(bonus.y);
  for (let y = py - BONUS_RADIUS; y <= py + BONUS_RADIUS; y++) {
    if (y < 0) continue;
    if (y >= terrain.height) {
      if (infiniteMap) bonus.y = Math.fround(bonus.y - terrain.height);
      else stopBonus(bonus, y);
      return;
    }
    for (let x = px - BONUS_RADIUS; x <= px + BONUS_RADIUS; x++) {
      if (x < 0) continue;
      if (x >= terrain.width || !terrain.material(x, y).wormPass) {
        stopBonus(bonus, y);
        return;
      }
    }
  }
}

/** PhysicsLX56::simulateBonus: gravity, native 5x5 solid scan and stop-at-first-hit behavior. */
export function simulateBonuses(
  bonuses: MatchBonus[],
  terrain: PhysicsTerrainPort,
  dtMs = PHYSICS_MS,
  infiniteMap = false,
): void {
  const dt = Math.fround(Math.fround(dtMs) * Math.fround(0.001));
  for (const bonus of bonuses) {
    moveBonus(bonus, dt);
    collideBonus(bonus, terrain, infiniteMap);
  }
}

/** Explosion consumes nearby bonuses in native fixed-slot order before recursively exploding them. */
export function takeExplosionBonus(
  bonuses: MatchBonus[],
  x: number,
  y: number,
): MatchBonus | undefined {
  let index = -1;
  for (let i = 0; i < bonuses.length; i++) {
    const bonus = bonuses[i]!;
    if (
      Math.abs(bonus.x - x) <= 15 &&
      Math.abs(bonus.y - y) <= 15 &&
      (index < 0 || bonus.id < bonuses[index]!.id)
    )
      index = i;
  }
  if (index < 0) return;
  return bonuses.splice(index, 1)[0];
}
