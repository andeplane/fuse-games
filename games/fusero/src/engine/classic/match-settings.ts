/**
 * Source-derived OpenLieroX Classic death-match rules; this is an altered TypeScript port.
 * Original code: Jason Boettcher, Dark Charlie, Albert Zeyer and OpenLieroX contributors.
 * OpenLieroX commit 0a20c6d0a10ed63b28a15f05c771913c294efbf6; code under LGPL.
 * See CGameMode.cpp, CServer_Game.cpp, CWorm.cpp, CGameObject.cpp and CMap.cpp.
 */
import {
  DEFAULT_SETTINGS,
  type ClassicSettings,
  type ClassicLoadout,
  type MatchRandom,
} from "./match-types.js";
import { CLASSIC_WEAPONS } from "./catalog.js";
import { isClassicLevelId } from "./level.js";
/** Actual startup default, not merely a bundled example: FeatureList defaultValue is Standard 100lt. */
const STANDARD_WEAPONS = new Set([
  "Blaster",
  "Cannon",
  "Chaingun",
  "Dart",
  "Doomsday",
  "Handgun",
  "Mini Rockets",
  "Napalm",
  "Shotgun",
  "Super Shotgun",
  "Uzi",
  "Winchester",
]);

export function allowedWeaponIds(
  settings: Pick<ClassicSettings, "restrictionPreset">,
): number[] {
  return CLASSIC_WEAPONS.filter(
    (weapon) =>
      settings.restrictionPreset === "all" || STANDARD_WEAPONS.has(weapon.name),
  ).map((weapon) => weapon.id);
}

/** Manual native selection permits duplicate weapons; do not silently impose a uniqueness rule. */
export function validLoadout(
  raw: unknown,
  settings: Pick<ClassicSettings, "restrictionPreset">,
): raw is ClassicLoadout {
  const allowed = new Set(allowedWeaponIds(settings));
  return (
    Array.isArray(raw) &&
    raw.length === 5 &&
    raw.every(
      (id) => typeof id === "number" && Number.isInteger(id) && allowed.has(id),
    )
  );
}

/** A missing/forbidden profile slot falls back to the first enabled mod weapon, independently for all five slots. */
export function defaultLoadout(
  settings: Pick<ClassicSettings, "restrictionPreset">,
): ClassicLoadout {
  const first = allowedWeaponIds(settings)[0]!;
  return [first, first, first, first, first];
}

/** Exact GetRandomWeapons cycling, including its native MAX(1, random) starting-index quirk. */
export function randomLoadout(
  settings: Pick<ClassicSettings, "restrictionPreset">,
  random: MatchRandom,
): ClassicLoadout {
  const allowed = new Set(allowedWeaponIds(settings));
  const result: number[] = [];
  for (let slot = 0; slot < 5; slot++) {
    const start = Math.max(1, random.nextInt(CLASSIC_WEAPONS.length - 1));
    let next = start,
      lastEnabled = -1;
    for (;;) {
      if (next >= CLASSIC_WEAPONS.length) next = 0;
      if (allowed.has(next)) {
        if (!result.includes(next)) break;
        lastEnabled = next;
      }
      next++;
      if (next === start) {
        next = lastEnabled;
        break;
      }
    }
    result.push(next);
  }
  return [result[0]!, result[1]!, result[2]!, result[3]!, result[4]!];
}

const integer = (raw: unknown, low: number, high: number): raw is number =>
  typeof raw === "number" && Number.isInteger(raw) && raw >= low && raw <= high;
const finite = (raw: unknown, low: number, high: number): raw is number =>
  typeof raw === "number" && Number.isFinite(raw) && raw >= low && raw <= high;

function validLimits(value: Record<string, unknown>) {
  return (
    integer(value.killLimit, -1, 150) &&
    integer(value.timeLimitMs, -1, 1_200_000) &&
    (value.lives === -2 || integer(value.lives, 0, 150))
  );
}
function validRespawn(value: Record<string, unknown>) {
  return (
    integer(value.respawnTimeMs, 0, 20_000) &&
    integer(value.maxRespawnTimeMs, -1, 20_000)
  );
}

function readSettingsRecord(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const value = raw as Record<string, unknown>;
  const keys = Object.keys(DEFAULT_SETTINGS);
  if (
    Object.keys(value).length !== keys.length ||
    keys.some((key) => !Object.hasOwn(value, key))
  )
    return;
  return value;
}

/** Exact boundary shape; extra fields and NaN must not enter a peer checkpoint. */
export function parseSettings(raw: unknown): ClassicSettings | undefined {
  const value = readSettingsRecord(raw);
  if (!value) return;
  if (
    !isClassicLevelId(value.level) ||
    typeof value.display !== "boolean" ||
    !validLimits(value) ||
    typeof value.bonuses !== "boolean" ||
    !finite(value.loadingTime, 0, 500) ||
    (value.restrictionPreset !== "standard-100lt" &&
      value.restrictionPreset !== "all") ||
    !validRespawn(value) ||
    typeof value.suicideDecreasesScore !== "boolean" ||
    !finite(value.deathDecreasesScore, 0, 5) ||
    typeof value.allowNegativeScore !== "boolean" ||
    typeof value.selfInjure !== "boolean"
  )
    return;
  return { ...value } as unknown as ClassicSettings;
}
