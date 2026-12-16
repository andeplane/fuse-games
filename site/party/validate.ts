import {
  partyRoundComplete,
  partySlots,
  validPartyConfig,
  validPick,
  validRoomCode,
  type PartyPick,
  type PartySnapshot,
  type PartyStanding,
} from "fuse-network-protocol";
import { validPlayerName } from "fuse-platform/player-name";
import { validAssignment } from "fuse-ui/party-game";

const memberId = (id: unknown): id is string =>
  typeof id === "string" && /^[0-9a-f]{24}$/.test(id);
const integer = (n: number, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(n) && n >= min && n <= max;

function standings(rows: PartyStanding[], players: Set<string>): boolean {
  if (!Array.isArray(rows) || rows.length !== players.size) return false;
  const ids = new Set<string>();
  for (const row of rows) {
    if (
      !row ||
      !players.has(row.id) ||
      ids.has(row.id) ||
      !integer(row.place, 1, players.size) ||
      !integer(row.points)
    )
      return false;
    ids.add(row.id);
  }
  return true;
}

/** Validate the entire public projection before the client replaces its last
 * good snapshot or opens an assigned game with a private room credential. */
export function validPartySnapshot(value: unknown): value is PartySnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as PartySnapshot;
  const lobby = p.phase === "lobby",
    playing = p.phase === "playing";
  if (
    typeof p.code !== "string" ||
    !validRoomCode(p.code) ||
    !integer(p.revision, 1) ||
    !integer(p.lobbyGeneration, 1) ||
    (p.serverNow !== undefined && !integer(p.serverNow)) ||
    !memberId(p.selfId) ||
    typeof p.display !== "boolean" ||
    typeof p.tvOnline !== "boolean" ||
    !["lobby", "playing", "results", "finished"].includes(p.phase) ||
    !Array.isArray(p.players) ||
    !integer(p.players.length, lobby ? 1 : 2, 5) ||
    !Array.isArray(p.results) ||
    p.results.length > 6 ||
    !Array.isArray(p.remaining) ||
    p.remaining.length > 6 ||
    !Array.isArray(p.scores) ||
    !Array.isArray(p.roundScores) ||
    !integer(p.elapsedMs)
  )
    return false;
  const n = p.players.length;
  // A lobby can still show the host's playlist after a change in player count.
  if (
    lobby
      ? ![2, 3, 4, 5].some((count) => validPartyConfig(p.config, count))
      : !validPartyConfig(p.config, n)
  )
    return false;
  const players = new Set<string>(),
    slots = new Set<number>();
  const picks = new Map<string, PartyPick>();
  for (const pick of p.config.picks) {
    if (!pick) return false;
    picks.set(pick.gameId, pick);
  }
  const homes = new Set<string>();
  for (const m of p.players) {
    if (
      !m ||
      !memberId(m.id) ||
      players.has(m.id) ||
      !integer(m.slot, 0, 4) ||
      slots.has(m.slot) ||
      !validPlayerName(m.name) ||
      typeof m.online !== "boolean" ||
      typeof m.ready !== "boolean"
    )
      return false;
    players.add(m.id);
    slots.add(m.slot);
    if (m.home !== undefined) {
      if (
        !p.config.homePicks ||
        !validPick(m.home, Math.max(2, n)) ||
        !picks.has(m.home.gameId) ||
        homes.has(m.home.gameId)
      )
        return false;
      homes.add(m.home.gameId);
      picks.set(m.home.gameId, m.home);
    }
  }
  if (
    !players.has(p.hostId) ||
    players.has(p.selfId) === p.display ||
    (p.pendingReports !== undefined &&
      !integer(p.pendingReports, 0, playing ? n : 0)) ||
    (p.disputed !== undefined && typeof p.disputed !== "boolean") ||
    (p.disputed && (!playing || (p.pendingReports ?? 0) < 2)) ||
    (!playing && p.assignment !== undefined)
  )
    return false;
  if (p.chooserId !== undefined || p.chooserUntil !== undefined) {
    if (
      p.phase !== "results" ||
      !p.config.trailingPicks ||
      p.remaining.length < 2 ||
      !p.chooserId ||
      !players.has(p.chooserId) ||
      p.chooserUntil === undefined ||
      !integer(p.chooserUntil)
    )
      return false;
  }
  if (lobby)
    return (
      !p.remaining.length &&
      !p.results.length &&
      !p.scores.length &&
      !p.roundScores.length &&
      !p.elapsedMs
    );
  if (
    !standings(p.scores, players) ||
    (p.roundScores.length
      ? !p.elapsedMs || !standings(p.roundScores, players)
      : p.elapsedMs !== 0) ||
    (p.config.homePicks && homes.size !== n)
  )
    return false;

  // A picked game is either complete, waiting, or the one currently assigned.
  const matches = (pick: PartyPick) => {
    const selected = picks.get(pick.gameId);
    return (
      selected &&
      pick.preset === selected.preset &&
      pick.rounds === selected.rounds &&
      pick.minutes === selected.minutes
    );
  };
  for (const pick of p.remaining) {
    if (!validPick(pick, n) || !matches(pick)) return false;
    picks.delete(pick.gameId);
  }
  for (const result of p.results) {
    const pick = result && picks.get(result.gameId);
    if (
      !pick ||
      !integer(result.rounds, 1) ||
      (!pick.minutes && result.rounds !== pick.rounds) ||
      !standings(result.standings, players)
    )
      return false;
    picks.delete(result.gameId);
  }
  if (!playing)
    return (
      picks.size === 0 &&
      !!p.results.length &&
      !!p.roundScores.length &&
      (p.phase === "finished") === !p.remaining.length
    );
  if (picks.size !== 1) return false;
  const a = p.assignment;
  if (p.display && !p.config.shared) return a === undefined;
  const [gameId] = picks.keys();
  if (
    !gameId ||
    !a ||
    !validAssignment(a, gameId, a.code) ||
    !matches(a.pick) ||
    a.shared !== p.config.shared ||
    a.display !== p.display ||
    a.seats.length !== n ||
    partyRoundComplete(a.pick, {
      rounds: a.round - 1,
      elapsedMs: p.elapsedMs,
    }) ||
    (a.round === 1) !== (p.roundScores.length === 0)
  )
    return false;
  // The party host may have changed since this round was assigned. The child
  // keeps its own host and its original seats for the duration of the attempt.
  return partySlots(p.players, gameId, a.round).every(({ id, name, slot }) =>
    a.seats.some((s) => s.id === id && s.slot === slot && s.name === name),
  );
}
