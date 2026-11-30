import type { MatchResult } from "fuse-platform";
import type { FuseFrogsStats } from "../platform.js";
import { ranking, type FuseFrogsRoom } from "./rules.js";

/**
 * One player's result as `fuse-platform` stores it (`parseFuseFrogsStats` is its boundary): the fields it reads itself,
 * and the run's swarms and taps.
 */
export type FuseFrogsPlayerResult = FuseFrogsStats;

/** 1 plus the number of `ids` strictly ahead by swarms then earlier last clear; equal runs share a place. */
function places(room: FuseFrogsRoom, ids: string[]): Record<string, number> {
  const better = (a: string, b: string) => {
    const x = room.runs[a]!,
      y = room.runs[b]!;
    return (
      x.swarms > y.swarms ||
      (x.swarms === y.swarms && x.lastClearMs < y.lastClearMs)
    );
  };
  return Object.fromEntries(
    ids.map((id) => [id, 1 + ids.filter((other) => better(other, id)).length]),
  );
}

/** The rows of the runs `ids`, placed among themselves, in slot order; `winner` is the one round win. */
function rows(
  room: FuseFrogsRoom,
  ids: string[],
  winner: string,
): FuseFrogsPlayerResult[] {
  const place = places(room, ids),
    present = new Set(room.present);
  return [...ids]
    .sort(
      (a, b) => room.roster[a]!.slot - room.roster[b]!.slot || (a < b ? -1 : 1),
    )
    .map((id) => {
      const run = room.runs[id]!,
        entry = room.roster[id]!;
      return {
        playerId: id,
        name: entry.name,
        slot: entry.slot,
        roundsPlayed: 1,
        roundWins: id === winner ? 1 : 0,
        matchScoreUnits: run.swarms,
        matchPlacement: place[id]!,
        earlyExits: present.has(id) ? 0 : 1,
        swarms: run.swarms,
        taps: run.taps,
      };
    });
}

/**
 * The finished match as every replica computes it, or undefined before it is over. The match is one run: placement by
 * swarms, then the earlier last clear; `matchScoreUnits` is the swarms. A player no longer here when it ended left
 * early. Everything is read from the room as frozen at the tick it ended, so every device writes the same receipt.
 */
export function matchResult(
  room: FuseFrogsRoom,
): MatchResult<FuseFrogsPlayerResult> | undefined {
  if (room.stage !== "over" || !room.winner) return;
  return {
    matchId: room.matchId,
    length: 1,
    winnerId: room.winner,
    finishers: [...room.finishers],
    players: rows(room, Object.keys(room.runs), room.winner),
  };
}

/**
 * The run as a rating receipt (`round` 1, `length` 1): the players who were here when it ended, placed among
 * themselves, the best of them its winner. Undefined before the match is over, with nobody here, or for any other
 * round.
 */
export function roundResult(
  room: FuseFrogsRoom,
  round: number,
): MatchResult<FuseFrogsPlayerResult> | undefined {
  if (round !== 1 || room.stage !== "over") return;
  const present = new Set(room.present),
    ids = ranking(room).filter((id) => present.has(id)),
    winner = ids[0];
  if (!winner) return;
  return {
    matchId: room.matchId,
    round: 1,
    roundDuration: { version: 1, ticks: room.endTick - room.startTick },
    length: 1,
    winnerId: winner,
    finishers: [...room.finishers],
    players: rows(room, ids, winner),
  };
}

/** The ids of this match's runs, best first: the results screen's order. */
export const standings = (room: FuseFrogsRoom): string[] => ranking(room);
