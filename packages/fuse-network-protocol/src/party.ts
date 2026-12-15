import { validPick, type PartyPick } from "./party-catalog.js";

export interface PartyMember {
  id: string;
  name: string;
  slot: number;
  online: boolean;
  ready: boolean;
  home?: PartyPick;
}
export interface PartyConfig {
  picks: PartyPick[];
  shared: boolean;
  homePicks: boolean;
  trailingPicks: boolean;
}
export interface PartyScore {
  id: string;
  points: number;
}
export interface PartyStanding extends PartyScore {
  place: number;
}
export interface PartyResult {
  gameId: string;
  rounds: number;
  standings: PartyStanding[];
}
export interface PartySeat {
  id: string;
  peerId: string;
  name: string;
  slot: number;
}
/** Private to one device. Never put the token in a link or public party state. */
export interface PartyAssignment {
  attempt: string;
  code: string;
  token: string;
  host: boolean;
  display: boolean;
  shared: boolean;
  pick: PartyPick;
  seats: PartySeat[];
  displayPeerId?: string;
  round: number;
}
export interface PartySnapshot {
  code: string;
  revision: number;
  /** Independent votes can share a generation until settings or the roster change. */
  lobbyGeneration: number;
  /** Sampled at response time so devices can display the same chooser deadline. */
  serverNow?: number;
  selfId: string;
  hostId: string;
  display: boolean;
  tvOnline: boolean;
  players: PartyMember[];
  config: PartyConfig;
  phase: "lobby" | "playing" | "results" | "finished";
  remaining: PartyPick[];
  results: PartyResult[];
  scores: PartyStanding[];
  roundScores: PartyStanding[];
  elapsedMs: number;
  chooserId?: string;
  chooserUntil?: number;
  pendingReports?: number;
  disputed?: boolean;
  assignment?: PartyAssignment;
}
export interface PartyReceipt {
  attempt: string;
  elapsedMs: number;
  places: { id: string; place: number }[];
}
export type PartyCommand =
  | { type: "create"; name: string }
  | { type: "join"; name: string; display: boolean }
  | { type: "sync"; revision: number }
  | {
      type: "config";
      config: PartyConfig;
      revision: number;
      clearHomes?: boolean;
    }
  | { type: "home"; pick: PartyPick; lobbyGeneration: number }
  | { type: "ready"; ready: boolean; lobbyGeneration: number }
  | { type: "start"; revision: number }
  | { type: "report"; receipt: PartyReceipt }
  | { type: "retry"; attempt: string }
  | { type: "next"; gameId: string; revision: number }
  | { type: "lobby"; revision: number }
  | { type: "leave" };

export function validPartyConfig(
  raw: unknown,
  players: number,
): raw is PartyConfig {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const c = raw as Partial<PartyConfig>;
  const picks = c.picks;
  return (
    Object.keys(raw).length === 4 &&
    typeof c.shared === "boolean" &&
    typeof c.homePicks === "boolean" &&
    typeof c.trailingPicks === "boolean" &&
    Array.isArray(picks) &&
    picks.length >= (c.homePicks ? Math.max(2, players) : 2) &&
    picks.length <= 6 &&
    picks.every((pick) => validPick(pick, Math.max(2, players))) &&
    new Set(picks.map((p) => p.gameId)).size === picks.length
  );
}

/** Apply this once per round inside a game, and once to the final game ranks for the Cup. */
export function partyStandings(
  players: readonly { id: string }[],
  previous: readonly PartyScore[],
  places: readonly { id: string; place: number }[],
): PartyStanding[] {
  const rows = players
    .map(({ id }) => {
      const place = places.find((p) => p.id === id)?.place;
      let points = previous.find((p) => p.id === id)?.points ?? 0;
      if (place !== undefined) {
        for (const rival of places) {
          if (rival.id !== id)
            points += rival.place > place ? 2 : rival.place === place ? 1 : 0;
        }
      }
      return { id, points, place: 1 };
    })
    .sort((a, b) => b.points - a.points);
  rows.forEach((row, i) => {
    const above = rows[i - 1];
    row.place = above?.points === row.points ? above.place : i + 1;
  });
  return rows;
}

/** The game reports its completed native scoring unit, including ties. Never cut play short. */
export const partyRoundComplete = (
  pick: PartyPick,
  rounds: number,
  elapsedMs: number,
): boolean =>
  pick.minutes > 0 ? elapsedMs >= pick.minutes * 60_000 : rounds >= pick.rounds;

/** Opposing teams alternate even and odd slots. The Cup identity never changes with a game seat. */
export function partySlots(
  players: readonly PartyMember[],
  gameId: string,
  round: number,
): { id: string; name: string; slot: number }[] {
  const ordered = [...players].sort((a, b) => a.slot - b.slot);
  if (
    ordered.length === 4 &&
    (gameId === "fuseball" ||
      gameId === "fuse-volley" ||
      gameId === "killer-fuse")
  ) {
    const partner = 1 + ((round - 1) % 3);
    [ordered[2], ordered[partner]] = [ordered[partner]!, ordered[2]!];
    if (gameId === "killer-fuse") {
      // Keep the pairing, alternating which two players take the Queen roles.
      if (round % 2 === 0) ordered.push(...ordered.splice(0, 2));
    }
  } else if (gameId === "killer-fuse" && ordered.length > 2) {
    // Move both Queens on each match. For odd groups this covers everyone
    // in three matches and rotates the side receiving the extra bot.
    ordered.push(...ordered.splice(0, (2 * (round - 1)) % ordered.length));
  }
  return ordered.map(({ id, name }, slot) => ({ id, name, slot }));
}
