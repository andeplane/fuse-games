import { uint32, type SeatRecord } from "fuse-netcode";
import {
  CAPACITY,
  MAX_PARTICIPANTS,
  MAX_POINTS,
  MAX_ROUNDS,
  WINS_NEEDED,
  playerKey,
  validName,
  type PlayerStats,
  type RosterEntry,
  type RoundRecord,
} from "./rules.js";

const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** A record of counts keyed by known players, rebuilt as own data properties. */
function counts(
  raw: unknown,
  known: ReadonlySet<string>,
  most: number,
): Record<string, number> | undefined {
  if (!plain(raw)) return;
  const entries = Object.entries(raw);
  if (
    entries.length > MAX_PARTICIPANTS ||
    !entries.every(
      ([id, count]) => known.has(id) && uint32(count) && count <= most,
    )
  )
    return;
  return Object.fromEntries(entries) as Record<string, number>;
}

/** A sorted list of distinct known players, at most a room's seats: who was present when a round was decided. */
function idList(
  raw: unknown,
  known: ReadonlySet<string>,
): string[] | undefined {
  if (
    !Array.isArray(raw) ||
    raw.length > CAPACITY ||
    !raw.every(
      (id, index) =>
        typeof id === "string" &&
        known.has(id) &&
        (index === 0 || (raw[index - 1] as string) < id),
    )
  )
    return;
  return [...(raw as string[])];
}

function readRoster(rawRoster: readonly unknown[]) {
  const roster: Record<string, RosterEntry> = {};
  for (const raw of rawRoster) {
    if (!Array.isArray(raw) || raw.length !== 3) return;
    const [id, name, slot] = raw;
    if (
      !playerKey(id) ||
      Object.hasOwn(roster, id) ||
      !validName(name) ||
      !uint32(slot) ||
      slot >= CAPACITY
    )
      return;
    roster[id] = { name, slot };
  }
  return roster;
}

function validRoundClock(
  times: { at: number; decidedAt: number; durationTicks: number },
  clock: { round: number; tick: number; history: RoundRecord[] },
) {
  const { at, decidedAt, durationTicks } = times;
  const { round, tick, history } = clock;
  return !(
    !uint32(at) ||
    at < 1 ||
    at > round ||
    // Rounds are decided in order, one record each, and none after the room's tick.
    at <= (history.at(-1)?.round ?? 0) ||
    !uint32(decidedAt) ||
    !uint32(durationTicks) ||
    durationTicks > decidedAt ||
    decidedAt > tick ||
    decidedAt < (history.at(-1)?.tick ?? 0)
  );
}

function readHistory(
  rawHistory: readonly unknown[],
  known: ReadonlySet<string>,
  { round, tick }: { round: number; tick: number },
) {
  const history: RoundRecord[] = [];
  for (const raw of rawHistory) {
    if (!Array.isArray(raw) || raw.length !== 7) return;
    const [
      at,
      winnerId,
      roundScores,
      decidedAt,
      rawPresent,
      rawFinishers,
      durationTicks,
    ] = raw;
    const decided = counts(roundScores, known, MAX_POINTS),
      present = idList(rawPresent, known),
      finishers = idList(rawFinishers, known);
    if (
      !present ||
      !finishers ||
      !finishers.every((id) => present.includes(id)) ||
      !validRoundClock(
        { at, decidedAt, durationTicks },
        { round, tick, history },
      ) ||
      !known.has(winnerId as string) ||
      !decided
    )
      return;
    history.push({
      round: at,
      winnerId: winnerId as string,
      tick: decidedAt,
      durationTicks,
      scores: decided,
      present,
      finishers,
    });
  }
  return history;
}

function readStats(rawStats: readonly unknown[], players: ReadonlySet<string>) {
  const stats: Record<string, PlayerStats> = {};
  for (const raw of rawStats) {
    if (!Array.isArray(raw) || raw.length !== 5) return;
    const [id, rolls, holds, busts, bestTurn] = raw;
    if (
      typeof id !== "string" ||
      !players.has(id) ||
      Object.hasOwn(stats, id) ||
      !uint32(rolls) ||
      !uint32(holds) ||
      !uint32(busts) ||
      busts > rolls ||
      !uint32(bestTurn) ||
      bestTurn > MAX_POINTS
    )
      return;
    stats[id] = { rolls, holds, busts, bestTurn };
  }
  return stats;
}

/** A round stays in the history after a player leaves. Reconcile the
 * historical roster before admitting the scores and per-player statistics. */
export function readTallies(
  tallies: readonly unknown[],
  clock: { round: number; tick: number },
  seats: ReadonlyMap<string, SeatRecord>,
) {
  const [rawScores, rawWins, rawPlayed, rawRoster, rawHistory, rawStats] =
    tallies;
  if (
    !Array.isArray(rawRoster) ||
    rawRoster.length > MAX_PARTICIPANTS ||
    !Array.isArray(rawHistory) ||
    rawHistory.length > MAX_ROUNDS ||
    !Array.isArray(rawStats) ||
    rawStats.length > MAX_PARTICIPANTS
  )
    return;
  const roster = readRoster(rawRoster);
  if (!roster) return;
  const known = new Set(Object.keys(roster));
  const scores = counts(rawScores, known, MAX_POINTS),
    wins = counts(rawWins, known, WINS_NEEDED),
    played = counts(rawPlayed, known, MAX_ROUNDS);
  if (!scores || !wins || !played) return;
  const history = readHistory(rawHistory, known, clock);
  if (!history) return;
  // Anyone who took a turn: seated now, or remembered from a round.
  const players = new Set([...known, ...seats.keys()]);
  const stats = readStats(rawStats, players);
  if (!stats) return;
  return { known, scores, wins, played, roster, history, stats };
}
