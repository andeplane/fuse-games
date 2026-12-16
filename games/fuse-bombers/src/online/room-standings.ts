import { uint32 } from "fuse-netcode";
import type { PlayerResult } from "fuse-platform";
import { parseHistoryPlayer } from "fuse-platform/history-api";
import { ROUND_REASONS } from "../engine/index.js";
import {
  CAPACITY,
  verdict,
  list,
  type MatchFormat,
  type Room,
  type RoundRecord,
} from "./room-model.js";
import * as names from "./names.js";

function validStats(
  players: PlayerResult[],
  winner: string,
  rawFinishers: unknown[],
): boolean {
  return !players.some(
    (p) =>
      p.roundsPlayed !== 1 ||
      p.roundWins !== Number(p.playerId === winner) ||
      p.matchScoreUnits !== Number(p.playerId === winner) ||
      p.matchPlacement !== (!winner || p.playerId === winner ? 1 : 2) ||
      p.earlyExits !==
        Number(
          !p.playerId.startsWith(names.BOT_PREFIX) &&
            !rawFinishers.includes(p.playerId),
        ),
  );
}

function readPlayers(
  rawPlayers: unknown[],
  winner: string,
  rawFinishers: unknown[],
) {
  const players = rawPlayers.map((p) => parseHistoryPlayer(p, 1));
  if (
    !players.length ||
    players.some(
      (p) =>
        !p ||
        !names.playerKey(p.playerId) ||
        !names.validName(p.name) ||
        p.slot >= CAPACITY,
    ) ||
    new Set(players.map((p) => p!.playerId)).size !== players.length ||
    new Set(players.map((p) => p!.slot)).size !== players.length ||
    new Set(rawFinishers).size !== rawFinishers.length ||
    !rawFinishers.every(
      (id) =>
        typeof id === "string" &&
        players.some((p) => p?.playerId === id) &&
        !id.startsWith(names.BOT_PREFIX),
    )
  )
    return;
  if (winner !== "" && !players.some((p) => p?.playerId === winner)) return;
  if (!validStats(players as PlayerResult[], winner, rawFinishers)) return;

  return players as PlayerResult[];
}
function readRecord(
  raw: unknown,
  i: number,
  tick: number,
): RoundRecord | undefined {
  if (!list(raw, 6) || raw.length !== 6) return;
  const [number, winner, reason, at, rawPlayers, rawFinishers] = raw;
  const kind = ROUND_REASONS.find((r) => r === reason);
  if (number !== i + 1 || !kind || typeof winner !== "string") return;
  if (winner !== "" && !names.playerKey(winner)) return;
  if (
    !uint32(at) ||
    at > tick ||
    !list(rawPlayers, CAPACITY) ||
    !list(rawFinishers, CAPACITY)
  )
    return;
  const players = readPlayers(rawPlayers, winner, rawFinishers);
  if (!players) return;
  return {
    round: i + 1,
    tick: at,
    players,
    finishers: [...rawFinishers] as string[],
    winner,
    reason: kind,
  };
}

type Records = Pick<Room, "stage" | "play"> & { rawResults: unknown[] };

export function readStandings(
  { stage, play, rawResults }: Records,
  tick: number,
  format: MatchFormat,
) {
  // Round by round from the first; the crowns are counted from them. A decided match plays no further round, so only
  // the latest result of a match that is over or between rounds may decide it (the checks below say which).
  const results: RoundRecord[] = [],
    wins: Record<string, number> = {};
  for (const [i, raw] of rawResults.entries()) {
    const record = readRecord(raw, i, tick);
    if (!record) return;
    results.push(record);
    const { winner } = record;
    if (winner) wins[winner] = (wins[winner] ?? 0) + 1;
    const latest = i === rawResults.length - 1 && stage !== "running";
    if (
      !latest &&
      verdict({ wins, results, round: i + 1, play }, format) !== undefined
    )
      return;
  }

  return { wins, results };
}
