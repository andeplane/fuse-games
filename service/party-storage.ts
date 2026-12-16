import { validCode, validToken } from "fuse-network-be";
import { validPlayerName } from "fuse-platform/player-name";
import {
  partyMemberIds,
  partyPhase,
  validPartyId,
  validPartyStandings,
  validPartySetup,
  validPick,
  wireField,
  type PartyPick,
} from "fuse-network-protocol";
import {
  canonicalReceipt,
  isMember,
  type StoredParty,
  type Attempt,
} from "./party-state.js";

const MAX_PAYLOAD_LENGTH = 64_000;
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

function validHeader(p: StoredParty, code: string) {
  return (
    !!p &&
    p.code === code &&
    p.version === 1 &&
    positive(p.revision) &&
    positive(p.lobbyGeneration) &&
    p.lobbyGeneration <= p.revision &&
    Number.isSafeInteger(p.expiresAt) &&
    validPartySetup(p)
  );
}

type Players = ReadonlySet<string>;
type Eligible = (pick: PartyPick) => boolean;

function validMembers(p: StoredParty, players: Players, eligible: Eligible) {
  return (
    players.has(p.hostId) &&
    p.players.every((m) => !m.home || eligible(m.home)) &&
    wireField.isBoolean(p.tvOnline) &&
    (p.tvId === undefined || (validPartyId(p.tvId) && !players.has(p.tvId))) &&
    wireField.isRecord(p.seen) &&
    Object.entries(p.seen).every(
      ([id, at]) => isMember(p, id) && Number.isSafeInteger(at),
    )
  );
}

function validScores(p: StoredParty, players: Players) {
  return (
    Array.isArray(p.roundScores) &&
    (!p.roundScores.length || validPartyStandings(p.roundScores, players)) &&
    Array.isArray(p.scores) &&
    (p.phase === partyPhase.lobby
      ? !p.scores.length
      : validPartyStandings(p.scores, players)) &&
    Number.isSafeInteger(p.elapsedMs) &&
    p.elapsedMs >= 0
  );
}

function validGames(p: StoredParty, players: Players, eligible: Eligible) {
  if (
    !Array.isArray(p.remaining) ||
    !p.remaining.every(eligible) ||
    !Array.isArray(p.results) ||
    !p.results.every(
      (r) => positive(r.rounds) && validPartyStandings(r.standings, players),
    )
  )
    return false;
  const games = [
    ...p.remaining,
    ...p.results,
    ...(p.active ? [p.active.pick] : []),
  ].map((g) => g.gameId);
  return (
    games.length ===
      (p.phase === partyPhase.lobby ? 0 : p.config.picks.length) &&
    new Set(games).size === games.length &&
    games.every((game) => p.config.picks.some((m) => m.gameId === game))
  );
}

function validAttempt(a: Attempt, players: Players, eligible: Eligible) {
  return (
    players.has(a.hostId) &&
    validCode(a.code) &&
    validToken(a.secret) &&
    /^[a-f0-9]{32}$/.test(a.attempt) &&
    positive(a.round) &&
    wireField.isBoolean(a.provisioned) &&
    eligible(a.pick)
  );
}

function validRound(p: StoredParty, players: Players, eligible: Eligible) {
  if (
    p.chooserId !== undefined &&
    (!players.has(p.chooserId) || !Number.isSafeInteger(p.chooserUntil))
  )
    return false;
  const a = p.active;
  if (!a) return p.phase !== partyPhase.playing;
  if (
    p.phase !== partyPhase.playing ||
    !validAttempt(a, players, eligible) ||
    !wireField.isRecord(a.reports)
  )
    return false;
  const reports = Object.entries(a.reports);
  if (!a.provisioned && reports.length) return false;
  return reports.every(
    ([id, r]) =>
      players.has(id) &&
      JSON.stringify(canonicalReceipt(p.players, a, r)) === JSON.stringify(r),
  );
}

function validStored(p: StoredParty, code: string) {
  if (!validHeader(p, code)) return false;
  const players = partyMemberIds(p.players, validPlayerName);
  if (!players) return false;
  const eligible: Eligible = (pick) =>
    validPick(pick, Math.max(2, players.size)) &&
    p.config.picks.some((item) => item.gameId === pick.gameId);
  return (
    validMembers(p, players, eligible) &&
    validScores(p, players) &&
    validGames(p, players, eligible) &&
    validRound(p, players, eligible)
  );
}

export function parseStoredParty(
  raw: unknown,
  code: string,
): StoredParty | undefined {
  if (raw === undefined) return;
  if (
    wireField.isRecord(raw) &&
    typeof raw.payload === "string" &&
    raw.payload.length <= MAX_PAYLOAD_LENGTH
  ) {
    try {
      const p: StoredParty = JSON.parse(raw.payload);
      if (validStored(p, code)) return p;
    } catch {
      // Reject the entire stored value. Never overwrite it with a partial recovery.
    }
  }
  throw new Error("Invalid stored party");
}
