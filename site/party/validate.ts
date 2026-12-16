import * as protocol from "fuse-network-protocol";
import type {
  PartyPick,
  PartyResult,
  PartySnapshot,
  PartyAssignment,
} from "fuse-network-protocol";
import { validPlayerName } from "fuse-platform/player-name";
import { validAssignment } from "fuse-ui/party-game";

const integer = (n: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const flag = (value: unknown): value is boolean => typeof value === "boolean";

function validEnvelope(p: PartySnapshot) {
  return (
    typeof p.code === "string" &&
    protocol.validRoomCode(p.code) &&
    integer(p.revision, 1) &&
    integer(p.lobbyGeneration, 1) &&
    (p.serverNow === undefined || integer(p.serverNow)) &&
    protocol.validPartyId(p.selfId) &&
    flag(p.display) &&
    flag(p.tvOnline)
  );
}

function validProgress(p: PartySnapshot) {
  return (
    Array.isArray(p.results) &&
    p.results.length <= protocol.MAX_PARTY_PICKS &&
    Array.isArray(p.remaining) &&
    p.remaining.length <= protocol.MAX_PARTY_PICKS &&
    Array.isArray(p.scores) &&
    Array.isArray(p.roundScores) &&
    integer(p.elapsedMs)
  );
}

function playlist(p: PartySnapshot) {
  const picks = new Map<string, PartyPick>();
  for (const pick of p.config.picks) {
    if (!pick) return;
    picks.set(pick.gameId, pick);
  }
  return picks;
}

function validHome(
  p: PartySnapshot,
  home: PartyPick,
  picks: Map<string, PartyPick>,
) {
  return (
    p.config.homePicks &&
    protocol.validPick(home, Math.max(2, p.players.length)) &&
    picks.has(home.gameId)
  );
}

/** Replace defaults only with distinct home games belonging to this playlist. */
function selectedGames(p: PartySnapshot) {
  const picks = playlist(p);
  if (!picks) return;
  const homes = new Set<string>();
  for (const { home } of p.players) {
    if (home === undefined) continue;
    if (!validHome(p, home, picks) || homes.has(home.gameId)) return;
    homes.add(home.gameId);
    picks.set(home.gameId, home);
  }
  if (
    p.phase !== protocol.partyPhase.lobby &&
    p.config.homePicks &&
    homes.size !== p.players.length
  )
    return;
  return picks;
}

function validReports(p: PartySnapshot) {
  const playing = p.phase === protocol.partyPhase.playing;
  return (
    (p.pendingReports === undefined ||
      integer(p.pendingReports, 0, playing ? p.players.length : 0)) &&
    (p.disputed === undefined || flag(p.disputed)) &&
    (!p.disputed || (playing && (p.pendingReports ?? 0) >= 2)) &&
    (playing || p.assignment === undefined)
  );
}

function validChooser(p: PartySnapshot, players: ReadonlySet<string>) {
  if (p.chooserId === undefined && p.chooserUntil === undefined) return true;
  return (
    p.phase === protocol.partyPhase.results &&
    p.config.trailingPicks &&
    p.remaining.length >= 2 &&
    !!p.chooserId &&
    players.has(p.chooserId) &&
    p.chooserUntil !== undefined &&
    integer(p.chooserUntil)
  );
}

function validScores(p: PartySnapshot, players: ReadonlySet<string>) {
  return (
    protocol.validPartyStandings(p.scores, players) &&
    (p.roundScores.length
      ? !!p.elapsedMs && protocol.validPartyStandings(p.roundScores, players)
      : p.elapsedMs === 0)
  );
}

function matches(pick: PartyPick, selected: PartyPick | undefined): boolean {
  return (
    !!selected &&
    pick.gameId === selected.gameId &&
    pick.preset === selected.preset &&
    pick.rounds === selected.rounds &&
    pick.minutes === selected.minutes
  );
}

function validResult(
  result: PartyResult,
  pick: PartyPick | undefined,
  players: ReadonlySet<string>,
) {
  return (
    !!pick &&
    integer(result.rounds, 1) &&
    (!!pick.minutes || result.rounds === pick.rounds) &&
    protocol.validPartyStandings(result.standings, players)
  );
}

/** Consume each game exactly once. Only the currently assigned game may remain. */
function consumeGames(
  p: PartySnapshot,
  players: ReadonlySet<string>,
  picks: Map<string, PartyPick>,
) {
  for (const pick of p.remaining) {
    if (
      !protocol.validPick(pick, players.size) ||
      !matches(pick, picks.get(pick.gameId))
    )
      return false;
    picks.delete(pick.gameId);
  }
  for (const result of p.results) {
    if (!result || !validResult(result, picks.get(result.gameId), players))
      return false;
    picks.delete(result.gameId);
  }
  return true;
}

function validSeats(p: PartySnapshot, a: PartyAssignment) {
  // The party host may have changed since this round was assigned. The child
  // keeps its own host and its original seats for the duration of the attempt.
  return (
    a.seats.length === p.players.length &&
    protocol
      .partySlots(p.players, a.pick.gameId, a.round)
      .every(({ id, name, slot }) =>
        a.seats.some((s) => s.id === id && s.slot === slot && s.name === name),
      )
  );
}

function activeRound(p: PartySnapshot, a: PartyAssignment) {
  return (
    a.shared === p.config.shared &&
    a.display === p.display &&
    !protocol.partyRoundComplete(a.pick, {
      rounds: a.round - 1,
      elapsedMs: p.elapsedMs,
    }) &&
    (a.round === 1) === (p.roundScores.length === 0) &&
    validSeats(p, a)
  );
}

function validGame(p: PartySnapshot, picks: Map<string, PartyPick>) {
  if (picks.size !== 1) return false;
  const a = p.assignment;
  if (p.display && !p.config.shared) return a === undefined;
  const [selected] = picks.values();
  return (
    !!selected &&
    !!a &&
    validAssignment(a, selected.gameId, a.code) &&
    matches(a.pick, selected) &&
    activeRound(p, a)
  );
}

function emptyCup(p: PartySnapshot) {
  return (
    !p.remaining.length &&
    !p.results.length &&
    !p.scores.length &&
    !p.roundScores.length &&
    !p.elapsedMs
  );
}

function validCup(p: PartySnapshot, players: ReadonlySet<string>) {
  const picks = selectedGames(p);
  if (!picks) return false;
  if (p.phase === protocol.partyPhase.lobby) return emptyCup(p);
  if (
    players.size < 2 ||
    !validScores(p, players) ||
    !consumeGames(p, players, picks)
  )
    return false;
  if (p.phase === protocol.partyPhase.playing) return validGame(p, picks);
  return (
    picks.size === 0 &&
    !!p.results.length &&
    !!p.roundScores.length &&
    (p.phase === protocol.partyPhase.finished) === !p.remaining.length
  );
}

function validProjection(p: PartySnapshot) {
  const players = protocol.partyMemberIds(p.players, validPlayerName);
  return (
    !!players &&
    players.has(p.hostId) &&
    players.has(p.selfId) !== p.display &&
    validReports(p) &&
    validChooser(p, players) &&
    validCup(p, players)
  );
}

/** Validate the entire public projection before the client replaces its last
 * good snapshot or opens an assigned game with a private room credential. */
export function validPartySnapshot(value: unknown): value is PartySnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as PartySnapshot;
  return (
    validEnvelope(p) &&
    validProgress(p) &&
    protocol.validPartySetup(p) &&
    validProjection(p)
  );
}
