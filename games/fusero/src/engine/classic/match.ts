/**
 * Source-derived OpenLieroX Classic death-match rules; this is an altered TypeScript port.
 * Original code: Jason Boettcher, Dark Charlie, Albert Zeyer and OpenLieroX contributors.
 * OpenLieroX commit 0a20c6d0a10ed63b28a15f05c771913c294efbf6; code under LGPL.
 * See CGameMode.cpp, CServer_Game.cpp, CWorm.cpp, CGameObject.cpp and CMap.cpp.
 */
import type { ClassicSettings, MatchState, MatchWorm } from "./match-types.js";
export { DEFAULT_SETTINGS } from "./match-types.js";
export type { ClassicSettings, MatchState, MatchWorm } from "./match-types.js";

export {
  allowedWeaponIds,
  validLoadout,
  defaultLoadout,
  randomLoadout,
  parseSettings,
} from "./match-settings.js";

/** CWorm::getScore truncates the death penalty after a small precision allowance. */
export function score(worm: MatchWorm, settings: ClassicSettings): number {
  let result = worm.kills;
  if (settings.deathDecreasesScore > 0)
    result -= Math.trunc(
      Math.fround(
        Math.fround(worm.deaths * settings.deathDecreasesScore) + 0.01,
      ),
    );
  if (settings.suicideDecreasesScore) result -= worm.suicides;
  return result;
}

/** Round(float) in MathLib.cpp is ceil(double(x)-0.5), with ties towards negative infinity. */
const nativeRound = (value: number): number =>
  Math.ceil(Math.fround(value) - 0.5);

export function compareWorms(
  a: MatchWorm,
  b: MatchWorm,
  settings: ClassicSettings,
): number {
  if (settings.lives >= 0) {
    if (settings.killLimit > 0) {
      if (score(a, settings) >= settings.killLimit) return 1;
      if (score(b, settings) >= settings.killLimit) return -1;
    }
    if (a.lives > b.lives) return 1;
    if (a.lives < b.lives) return -1;
  }
  if (a.lives !== -1 && b.lives === -1) return 1;
  if (b.lives !== -1 && a.lives === -1) return -1;
  const difference = score(a, settings) - score(b, settings);
  if (difference) return difference > 0 ? 1 : -1;
  return nativeRound(Math.fround(a.damageScore - b.damageScore));
}

/** Worm iteration is stable slot order. Full ties retain the first worm, not the healthier worm. */
export function chooseWinner(
  worms: readonly MatchWorm[],
  settings: ClassicSettings,
): string | null {
  const ordered = [...worms].sort((a, b) => a.slot - b.slot);
  const living = ordered.filter((worm) => worm.lives !== -1);
  // Native getAliveWormCount/getFirstAliveWorm concern lives != WRM_OUT, including temporarily dead worms.
  if (living.length === 1) return living[0]!.id;
  let highest: MatchWorm | undefined;
  for (const worm of ordered)
    if (!highest || compareWorms(worm, highest, settings) > 0) highest = worm;
  return highest?.id ?? null;
}

export interface InjuryResult {
  damage: number;
  killed: boolean;
}

function recordDeath(
  state: MatchState,
  victim: MatchWorm,
  owner: MatchWorm | undefined,
  settings: ClassicSettings,
) {
  victim.health = 0;
  if (owner === victim) {
    if (settings.allowNegativeScore || score(victim, settings) > 0)
      victim.suicides++;
  } else if (owner) owner.kills++;
  if (settings.allowNegativeScore || score(victim, settings) > 0)
    victim.deaths++;
  if (victim.lives !== -2) victim.lives--;
  victim.alive = false;
  victim.respawnAtMs = state.elapsedMs + settings.respawnTimeMs;
  victim.respawnRequested = false;
  victim.canRespawnNow = false;
}
/** Default death match: no spawn grace. Exactly 0 health is still alive in CGameObject::injure. */
export function recordInjury(
  state: MatchState,
  victimId: string,
  amount: number,
  ownerId: string | null,
  settings: ClassicSettings,
): InjuryResult {
  const victim = state.worms.find((worm) => worm.id === victimId);
  if (state.phase !== "play" || !victim?.alive || !Number.isFinite(amount))
    return { damage: 0, killed: false };
  const owner = state.worms.find((worm) => worm.id === ownerId);
  if (amount > 0 && owner === victim && !settings.selfInjure)
    return { damage: 0, killed: false };
  const damage = Math.fround(amount);
  const realDamage = Math.min(victim.health, damage);
  if (owner && realDamage >= 0) {
    if (owner !== victim)
      owner.damageScore = Math.fround(owner.damageScore + realDamage);
    else if (settings.suicideDecreasesScore)
      owner.damageScore = Math.fround(owner.damageScore - realDamage);
  }
  victim.health = Math.fround(victim.health - damage);
  if (victim.health >= 0) return { damage: realDamage, killed: false };
  recordDeath(state, victim, owner, settings);
  return { damage: realDamage, killed: true };
}

/** Match timers and respawn use strict greater-than comparisons in the native server. */
export function shouldRespawn(
  worm: MatchWorm,
  elapsedMs: number,
  settings: ClassicSettings,
): boolean {
  if (worm.alive || worm.lives === -1 || !worm.weaponsReady) return false;
  if (
    worm.spawnedOnce &&
    (worm.respawnAtMs === null || elapsedMs <= worm.respawnAtMs)
  )
    return false;
  const diedAt = worm.spawnedOnce
    ? worm.respawnAtMs! - settings.respawnTimeMs
    : 0;
  return (
    worm.respawnRequested ||
    (settings.maxRespawnTimeMs >= 0 &&
      elapsedMs > diedAt + settings.maxRespawnTimeMs)
  );
}

/**
 * CServer::SimulateGame runs after the client's input/physics phase. If automatic respawn is disabled or not
 * yet due, a modern client is told it may request one; only a later eligible jump edge makes that request.
 */
export function updateRespawnEligibility(
  worm: MatchWorm,
  elapsedMs: number,
  settings: ClassicSettings,
): boolean {
  if (worm.alive || worm.lives === -1 || !worm.weaponsReady) return false;
  if (
    worm.spawnedOnce &&
    (worm.respawnAtMs === null || elapsedMs <= worm.respawnAtMs)
  )
    return false;
  if (shouldRespawn(worm, elapsedMs, settings)) return true;
  worm.canRespawnNow = true;
  return false;
}

/** The composition root also resets physics, input, rope and every slot's charge through their own contracts. */
export function resetSpawnMatchState(
  worm: MatchWorm,
  position: { x: number; y: number },
): void {
  worm.x = Math.fround(position.x);
  worm.y = Math.fround(position.y);
  worm.health = 100;
  worm.alive = true;
  worm.spawnedOnce = true;
  worm.respawnRequested = false;
  worm.canRespawnNow = false;
  worm.respawnAtMs = null;
}

/** One native deathmatch, with no invented crowns, intermission rounds or warmup countdown. */
export function stepMatch(
  state: MatchState,
  settings: ClassicSettings,
  solo = false,
  serverElapsedMs = state.elapsedMs,
): boolean {
  if (state.phase === "done") return true;
  const limit =
    settings.killLimit > 0 &&
    state.worms.some((worm) => score(worm, settings) >= settings.killLimit);
  const timeout =
    settings.timeLimitMs > 0 && serverElapsedMs > settings.timeLimitMs;
  const remaining = state.worms.filter((worm) => worm.lives !== -1).length;
  const minimum = solo && state.worms.length === 1 ? 1 : 2;
  if (!limit && !timeout && remaining >= minimum) return false;
  state.phase = "done";
  state.winner = chooseWinner(state.worms, settings);
  return true;
}

export {
  BONUS_FREQUENCY_MS,
  BONUS_LIFE_MS,
  stepBonuses,
  collectBonus,
  simulateBonuses,
  takeExplosionBonus,
  findSpawnPoint,
} from "./match-bonuses.js";
