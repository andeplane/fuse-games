import { createHmac } from "node:crypto";
import { peerId } from "fuse-network-be";
import {
  partySlots,
  type PartyAssignment,
  type PartySnapshot,
} from "fuse-network-protocol";
import type { Attempt, StoredParty } from "./party-state.js";

/** Keys are unique per attempt. A player never receives a sibling's credential. */
export const childToken = (active: Attempt, id: string) =>
  createHmac("sha256", active.secret).update(id).digest("hex");

export function assignment(
  p: StoredParty,
  id: string,
): PartyAssignment | undefined {
  const active = p.active;
  if (!active || (id === p.tvId && !p.config.shared)) return;
  const { attempt, code, pick, round } = active;
  const seats = partySlots(p.players, pick.gameId, round).map((seat) => ({
    ...seat,
    peerId: peerId(childToken(active, seat.id)),
  }));
  return {
    attempt,
    code,
    pick,
    round,
    seats,
    shared: p.config.shared,
    ...(p.tvId && p.config.shared
      ? { displayPeerId: peerId(childToken(active, p.tvId)) }
      : {}),
    token: childToken(active, id),
    display: id === p.tvId,
    host: active.hostId === id,
  };
}

export function votes(active: Attempt) {
  const counts = new Map<string, number>();
  for (const receipt of Object.values(active.reports)) {
    const key = JSON.stringify(receipt);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function snapshot(
  p: StoredParty,
  id: string,
  serverNow?: number,
): PartySnapshot {
  // Whitelist public fields even when reading old or extended database records.
  return {
    code: p.code,
    revision: p.revision,
    lobbyGeneration: p.lobbyGeneration,
    serverNow,
    selfId: id,
    hostId: p.hostId,
    display: id === p.tvId,
    tvOnline: p.tvOnline,
    players: p.players,
    config: p.config,
    phase: p.phase,
    remaining: p.remaining,
    results: p.results,
    scores: p.scores,
    roundScores: p.roundScores,
    elapsedMs: p.elapsedMs,
    chooserId: p.chooserId,
    chooserUntil: p.chooserUntil,
    assignment: assignment(p, id),
    pendingReports: p.active ? Object.keys(p.active.reports).length : 0,
    disputed: p.active ? votes(p.active).size > 1 : false,
  };
}
