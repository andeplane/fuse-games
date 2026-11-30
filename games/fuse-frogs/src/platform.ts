import {
  MAX_MATCH_PARTICIPANTS,
  type GameRegistration,
  type PlayerResult,
} from "fuse-platform";
import {
  CAPACITY,
  MAX_SWARMS,
  MAX_TAPS,
  isBotId,
  validName,
} from "./game/basics.js";

/**
 * Fuse Frogs' part of the shared backend (`fuse-platform`): what a player's reported stats are and what a confirmed
 * match adds to an account. The room service registers it in `service/history.ts`; attestation, settlement, Elo and
 * storage are the platform's. It imports only `basics.ts`, so the service never loads the netcode.
 */

/** One player's result as the platform stores it; `FuseFrogsPlayerResult` in `game/result.ts` is the same shape. */
export interface FuseFrogsStats extends PlayerResult {
  /** Boards cleared in the run. */
  swarms: number;
  taps: number;
}
export const TOTAL_KEYS = [
  "matches",
  "wins",
  "swarms",
  "taps",
  "bestSwarms",
] as const;
export type FuseFrogsTotalsRecord = Record<(typeof TOTAL_KEYS)[number], number>;
/** An account's standing in Fuse Frogs beside its rating. */
export interface FuseFrogsTotals {
  totals: FuseFrogsTotalsRecord;
}

const KEYS = [
  "playerId",
  "name",
  "slot",
  "roundsPlayed",
  "roundWins",
  "matchScoreUnits",
  "matchPlacement",
  "earlyExits",
  "swarms",
  "taps",
] as const satisfies readonly (keyof FuseFrogsStats)[];
type Counter = Exclude<(typeof KEYS)[number], "playerId" | "name">;
const COUNTERS = KEYS.slice(2) as readonly Counter[];

const count = (value: unknown, most: number): value is number =>
  Number.isSafeInteger(value) &&
  (value as number) >= 0 &&
  (value as number) <= most;
const plain = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** The storage and wire boundary for one player: every field checked, unknown ones refused, rebuilt in one key order. */
export function parseFuseFrogsStats(
  raw: unknown,
  rounds: number,
): FuseFrogsStats | undefined {
  if (!plain(raw)) return;
  const keys = Object.keys(raw);
  if (
    keys.length !== KEYS.length ||
    !KEYS.every((key) => Object.hasOwn(raw, key))
  )
    return;
  const { playerId, name } = raw;
  if (
    typeof playerId !== "string" ||
    !(/^[a-f0-9]{24}$/.test(playerId) || isBotId(playerId)) ||
    !validName(name)
  )
    return;
  const most: Record<Counter, number> = {
    slot: CAPACITY - 1,
    roundsPlayed: rounds,
    roundWins: rounds,
    // The swarms of the run.
    matchScoreUnits: MAX_SWARMS,
    matchPlacement: MAX_MATCH_PARTICIPANTS,
    earlyExits: 1,
    swarms: MAX_SWARMS,
    taps: MAX_TAPS,
  };
  if (!COUNTERS.every((key) => count(raw[key], most[key]))) return;
  if ((raw.matchPlacement as number) < 1) return;
  // Every swarm took at least one tap, and the score is the swarms.
  if ((raw.taps as number) < (raw.swarms as number)) return;
  if (raw.matchScoreUnits !== raw.swarms) return;
  const player: Record<string, unknown> = {};
  for (const key of KEYS) player[key] = raw[key];
  return player as unknown as FuseFrogsStats;
}

export const emptyFuseFrogsTotals = (): FuseFrogsTotalsRecord =>
  Object.fromEntries(
    TOTAL_KEYS.map((key) => [key, 0]),
  ) as FuseFrogsTotalsRecord;

export const fuseFrogsRegistration: GameRegistration<
  FuseFrogsStats,
  FuseFrogsTotals,
  FuseFrogsTotalsRecord
> = {
  id: "fuse-frogs",
  minRatedRoundTicks: 20, // board.ts TICK_MS: one second of play
  isBot: isBotId,
  parseStats: parseFuseFrogsStats,
  emptyTotals: () => ({ totals: emptyFuseFrogsTotals() }),
  credit: (player) => ({
    matches: 1,
    // The one ranked winner (ties broken by slot), so two equal runs never both credit a win.
    wins: player.roundWins === 1 ? 1 : 0,
    swarms: player.swarms,
    taps: player.taps,
    bestSwarms: player.swarms,
  }),
  addTotals(standing, credit) {
    for (const key of TOTAL_KEYS)
      standing.totals[key] =
        key === "bestSwarms"
          ? Math.max(standing.totals[key], credit[key])
          : standing.totals[key] + credit[key];
  },
  parseTotals(document) {
    if (document.totals === undefined)
      return { totals: emptyFuseFrogsTotals() };
    const stored = document.totals;
    if (
      !plain(stored) ||
      !TOTAL_KEYS.every((key) => count(stored[key], Number.MAX_SAFE_INTEGER))
    )
      return;
    const totals = emptyFuseFrogsTotals();
    for (const key of TOTAL_KEYS) totals[key] = stored[key] as number;
    return { totals };
  },
};
