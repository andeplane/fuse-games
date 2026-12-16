import {
  validPick,
  type PartyPick,
  DOUBLES_PLAYERS,
  PARTNER_ROTATION,
  isDoublesGame,
} from "./party-catalog.js";
import { isRecord, isBoolean } from "./fields.js";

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
export const partyPhase = {
  lobby: "lobby",
  playing: "playing",
  results: "results",
  finished: "finished",
} as const;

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
  phase: (typeof partyPhase)[keyof typeof partyPhase];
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

const CONFIG_FIELDS = 4;
export const MAX_PARTY_PICKS = 6;
const MS_PER_MINUTE = 60_000;

function validPicks(
  picks: unknown,
  { group, minPicks }: { group: number; minPicks: number },
): picks is PartyPick[] {
  return (
    Array.isArray(picks) &&
    picks.length >= minPicks &&
    picks.length <= MAX_PARTY_PICKS &&
    picks.every((pick) => validPick(pick, group)) &&
    new Set(picks.map((p) => p.gameId)).size === picks.length
  );
}

export function validPartyConfig(
  raw: unknown,
  players: number,
): raw is PartyConfig {
  const group = Math.max(2, players);
  return (
    isRecord(raw) &&
    Object.keys(raw).length === CONFIG_FIELDS &&
    isBoolean(raw.shared) &&
    isBoolean(raw.homePicks) &&
    isBoolean(raw.trailingPicks) &&
    validPicks(raw.picks, { group, minPicks: raw.homePicks ? group : 2 })
  );
}

type Placement = Pick<PartyStanding, "id" | "place">;

function pointsFor(id: string, places: readonly Placement[]): number {
  const place = places.find((p) => p.id === id)?.place;
  if (place === undefined) return 0;
  let points = 0;
  for (const rival of places) {
    if (rival.id === id) continue;
    if (rival.place > place) points += 2;
    else if (rival.place === place) points++;
  }
  return points;
}

/** Apply this once per round inside a game, and once to the final game ranks for the Cup. */
export function partyStandings(
  players: readonly { id: string }[],
  previous: readonly PartyScore[],
  places: readonly Placement[],
): PartyStanding[] {
  const rows = players
    .map(({ id }) => {
      const previousPoints = previous.find((p) => p.id === id)?.points ?? 0;
      return { id, points: previousPoints + pointsFor(id, places), place: 1 };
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
  { rounds, elapsedMs }: { rounds: number; elapsedMs: number },
): boolean =>
  pick.minutes > 0
    ? elapsedMs >= pick.minutes * MS_PER_MINUTE
    : rounds >= pick.rounds;

/** Opposing teams alternate even and odd slots. The Cup identity never changes with a game seat. */
export function partySlots(
  players: readonly PartyMember[],
  gameId: string,
  round: number,
): { id: string; name: string; slot: number }[] {
  const ordered = [...players].sort((a, b) => a.slot - b.slot);
  const hasQueens = gameId === "killer-fuse";
  if (
    ordered.length === DOUBLES_PLAYERS &&
    (isDoublesGame(gameId) || hasQueens)
  ) {
    const partner = 1 + ((round - 1) % PARTNER_ROTATION);
    [ordered[2], ordered[partner]] = [ordered[partner]!, ordered[2]!];
    // Keep the pairing, alternating which two players take the Queen roles.
    if (hasQueens && round % 2 === 0) ordered.push(...ordered.splice(0, 2));
  } else if (hasQueens && ordered.length > 2) {
    // Move both Queens on each match. For odd groups this covers everyone
    // in three matches and rotates the side receiving the extra bot.
    ordered.push(...ordered.splice(0, (2 * (round - 1)) % ordered.length));
  }
  return ordered.map(({ id, name }, slot) => ({ id, name, slot }));
}
