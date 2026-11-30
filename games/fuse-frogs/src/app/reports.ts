import type { MatchReceipt } from "fuse-ui/receipt-reporting";
import {
  isBotId,
  matchResult,
  roundResult,
  type FuseFrogsPlayerResult,
  type FuseFrogsRoom,
} from "../game/index.js";

/** One result this device owes the room service: the run's rated round receipt, or the whole match. */
export type DueReport = MatchReceipt<FuseFrogsPlayerResult>;

/**
 * The reports this device should send now. Every seated human reports what its own replica computed, and the service
 * keeps a result once a majority agree, so only confirmed history goes in: the run (round 1, the whole match) once the
 * confirmed tick reaches the tick it ended at, so a rollback cannot change it after that. A device that did not race
 * (the shared screen, a latecomer, a bot id) owes nothing.
 */
export function dueReports(
  room: FuseFrogsRoom,
  me: string,
  confirmedTick: number,
  sent: ReadonlySet<string>,
): DueReport[] {
  if (!me || isBotId(me) || room.stage !== "over") return [];
  if (room.endTick > confirmedTick || !room.finishers.includes(me)) return [];
  const due: DueReport[] = [];
  const roundKey = `${room.matchId}:1`;
  if (!sent.has(roundKey)) {
    const result = roundResult(room, 1);
    if (result) due.push({ key: roundKey, path: "round-results", result });
  }
  const matchKey = `${room.matchId}:match`;
  if (!sent.has(matchKey)) {
    const result = matchResult(room);
    if (result) due.push({ key: matchKey, path: "results", result });
  }
  return due;
}

export { sendReport, type ReportTransport } from "fuse-ui/receipt-reporting";
