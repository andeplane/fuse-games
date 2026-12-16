import { WEAPONS, type Weapon } from "./shot-log.js";
import { MAX_PLAYERS } from "./tuning.js";
/**
 * How many places a record written while a room sat five, then six, riders counts. Stored careers and match details
 * from then are still read: `parseCombat` pads them with empty places up to `MAX_PLAYERS`.
 */
const LEGACY_ROUND_PLACES: readonly number[] = [5, 6];
export const KILL_METHODS = [
  ...WEAPONS,
  "trail",
  "rider",
  "wall",
  "unknown",
] as const;
export type KillMethod = (typeof KILL_METHODS)[number];
export type MethodCounts = Record<KillMethod, number>;
export interface CombatStats {
  versus: Record<"human" | "ai", { kills: MethodCounts; deaths: MethodCounts }>;
  kills: MethodCounts;
  deaths: MethodCounts;
  uses: Record<Weapon, number>;
  victims: Record<string, number>;
  killers: Record<string, number>;
  roundPlaces: number[];
  selfDeaths: number;
}
export const methodCounts = (): MethodCounts =>
  Object.fromEntries(KILL_METHODS.map((k) => [k, 0])) as MethodCounts;
export const emptyCombat = (): CombatStats => ({
  versus: {
    human: { kills: methodCounts(), deaths: methodCounts() },
    ai: { kills: methodCounts(), deaths: methodCounts() },
  },
  kills: methodCounts(),
  deaths: methodCounts(),
  uses: Object.fromEntries(WEAPONS.map((k) => [k, 0])) as Record<
    Weapon,
    number
  >,
  victims: {},
  killers: {},
  roundPlaces: Array.from({ length: MAX_PLAYERS }, () => 0),
  selfDeaths: 0,
});
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const MAX_OPPONENTS = 128;
const MAX_OPPONENT_ID_LENGTH = 128;
function opponentCounts(
  value: unknown,
  count: (v: unknown) => boolean,
): value is Record<string, number> {
  return (
    object(value) &&
    Object.keys(value).length <= MAX_OPPONENTS &&
    Object.entries(value).every(
      ([id, n]) =>
        id.length > 0 &&
        id.length <= MAX_OPPONENT_ID_LENGTH &&
        !["__proto__", "constructor", "prototype"].includes(id) &&
        count(n),
    )
  );
}
function validVersus(
  raw: unknown,
  counts: (v: unknown, keys: readonly string[]) => boolean,
) {
  if (!object(raw) || Object.keys(raw).length !== 2) return false;
  for (const kind of ["human", "ai"]) {
    const split = raw[kind];
    if (
      !object(split) ||
      Object.keys(split).length !== 2 ||
      !counts(split.kills, KILL_METHODS) ||
      !counts(split.deaths, KILL_METHODS)
    )
      return false;
  }
  return true;
}

/** Shared strict boundary for persisted match detail and peer checkpoints. */
export function parseCombat(
  raw: unknown,
  max = Number.MAX_SAFE_INTEGER,
): CombatStats | undefined {
  const count = (v: unknown): v is number =>
    Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= max;
  const counts = (
    v: unknown,
    keys: readonly string[],
  ): v is Record<string, number> =>
    object(v) &&
    Object.keys(v).length === keys.length &&
    keys.every((k) => count(v[k]));
  if (
    !object(raw) ||
    Object.keys(raw).length !== 8 ||
    !counts(raw.kills, KILL_METHODS) ||
    !counts(raw.deaths, KILL_METHODS) ||
    !counts(raw.uses, WEAPONS) ||
    !count(raw.selfDeaths)
  )
    return;
  if (
    !validVersus(raw.versus, counts) ||
    !opponentCounts(raw.victims, count) ||
    !opponentCounts(raw.killers, count)
  )
    return;
  if (
    !Array.isArray(raw.roundPlaces) ||
    (!LEGACY_ROUND_PLACES.includes(raw.roundPlaces.length) &&
      raw.roundPlaces.length !== MAX_PLAYERS) ||
    !raw.roundPlaces.every(count)
  )
    return;
  const ordered = (
    value: unknown,
    keys: readonly string[],
  ): Record<string, number> =>
    Object.fromEntries(
      keys.map((key) => [key, (value as Record<string, number>)[key]!]),
    );
  const versus = raw.versus as Record<
    "human" | "ai",
    { kills: unknown; deaths: unknown }
  >;
  return {
    versus: {
      human: {
        kills: ordered(versus.human.kills, KILL_METHODS) as MethodCounts,
        deaths: ordered(versus.human.deaths, KILL_METHODS) as MethodCounts,
      },
      ai: {
        kills: ordered(versus.ai.kills, KILL_METHODS) as MethodCounts,
        deaths: ordered(versus.ai.deaths, KILL_METHODS) as MethodCounts,
      },
    },
    kills: ordered(raw.kills, KILL_METHODS) as MethodCounts,
    deaths: ordered(raw.deaths, KILL_METHODS) as MethodCounts,
    uses: ordered(raw.uses, WEAPONS) as Record<Weapon, number>,
    victims: ordered(raw.victims, Object.keys(raw.victims).sort()),
    killers: ordered(raw.killers, Object.keys(raw.killers).sort()),
    roundPlaces: Array.from(
      { length: MAX_PLAYERS },
      (_, place) => (raw.roundPlaces as number[])[place] ?? 0,
    ),
    selfDeaths: raw.selfDeaths,
  };
}
