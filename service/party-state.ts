import { status } from "./party-status.js";
import { votes } from "./party-projection.js";
export { childToken, assignment, snapshot } from "./party-projection.js";
import { RoomError } from "fuse-network-be";
import {
  partyRoundComplete,
  partyStandings,
  validPartyConfig,
  partyPhase,
  type PartyCommand,
  type PartyMember,
  type PartyPick,
  type PartyReceipt,
  type PartySnapshot,
} from "fuse-network-protocol";
import * as roster from "./party-roster.js";
export {
  createParty,
  isMember,
  PARTY_LIFETIME_MS,
  presence,
} from "./party-roster.js";

export interface Attempt {
  attempt: string;
  provisioned: boolean;
  code: string;
  secret: string;
  hostId: string;
  pick: PartyPick;
  round: number;
  reports: Record<string, PartyReceipt>;
}

/** The only private state is here, never on the public roster or invite. */
export interface StoredParty extends Omit<
  PartySnapshot,
  | "selfId"
  | "display"
  | "assignment"
  | "pendingReports"
  | "disputed"
  | "serverNow"
> {
  version: 1;
  expiresAt: number;
  seen: Record<string, number>;
  tvId?: string;
  active?: Attempt;
}

export interface PartyDraw {
  code: string;
  secret: string;
  attempt: string;
}

const CHOOSER_MS = 10_000;
const MAX_ROUND_MS = 3_600_000;
const DRAW_HEX_DIGITS = 8;
const HEX_RADIX = 16;

function beginRound(
  p: StoredParty,
  pick: PartyPick,
  round: number,
  draw: PartyDraw,
) {
  p.phase = partyPhase.playing;
  p.active = {
    ...draw,
    provisioned: false,
    hostId: p.hostId,
    pick,
    round,
    reports: {},
  };
}

function beginGame(p: StoredParty, pick: PartyPick, draw: PartyDraw) {
  p.remaining = p.remaining.filter((item) => item.gameId !== pick.gameId);
  delete p.chooserId;
  delete p.chooserUntil;
  p.elapsedMs = 0;
  p.roundScores = [];
  beginRound(p, pick, 1, draw);
}

function requireOnline(p: StoredParty) {
  if (p.players.some((m) => !m.online))
    throw new RoomError(status.conflict, "Wait for everyone to reconnect");
  if (p.config.shared && !p.tvOnline)
    throw new RoomError(status.conflict, "Connect the TV first");
}

function requireReady(p: StoredParty) {
  roster.requireLobby(p.phase);
  if (p.players.length < 2)
    throw new RoomError(status.conflict, "Invite another player");
  if (!validPartyConfig(p.config, p.players.length))
    throw new RoomError(status.conflict, "Adjust the playlist for this group");
  requireOnline(p);
  if (p.players.some((m) => !m.ready))
    throw new RoomError(status.conflict, "Wait for everyone to be ready");
  if (p.config.homePicks && p.players.some((m) => !m.home))
    throw new RoomError(status.conflict, "Everyone needs a home game");
}

function start(p: StoredParty, draw: PartyDraw) {
  requireReady(p);
  p.remaining = p.config.picks.map((pick) =>
    p.config.homePicks
      ? (p.players.find((m) => m.home?.gameId === pick.gameId)?.home ?? pick)
      : pick,
  );
  p.scores = partyStandings(p.players, [], []);
  const first = p.config.trailingPicks
    ? Number.parseInt(draw.attempt.slice(0, DRAW_HEX_DIGITS), HEX_RADIX) %
      p.remaining.length
    : 0;
  beginGame(p, p.remaining[first]!, draw);
}

/** Canonicalize participant order and reject partial or impossible result vectors. */
export function canonicalReceipt(
  players: PartyMember[],
  active: Attempt,
  receipt: PartyReceipt,
): PartyReceipt {
  if (!receipt || receipt.attempt !== active.attempt)
    throw new RoomError(status.conflict, "This round has ended");
  if (
    !Number.isSafeInteger(receipt.elapsedMs) ||
    receipt.elapsedMs < 1 ||
    receipt.elapsedMs > MAX_ROUND_MS ||
    !Array.isArray(receipt.places) ||
    receipt.places.length !== players.length
  )
    throw new RoomError(status.badRequest, "Invalid round result");
  const places = canonicalPlaces(players, receipt);
  return { attempt: active.attempt, elapsedMs: receipt.elapsedMs, places };
}

function canonicalPlaces(players: PartyMember[], receipt: PartyReceipt) {
  const places = players.map(({ id }) => {
    const place = receipt.places.find((m) => m?.id === id)?.place;
    if (
      typeof place !== "number" ||
      !Number.isSafeInteger(place) ||
      place < 1 ||
      place > players.length
    )
      throw new RoomError(status.badRequest, "Invalid round places");
    return { id, place };
  });
  if (!places.some((m) => m.place === 1))
    throw new RoomError(status.badRequest, "Missing first place");
  return places;
}

function report(
  p: StoredParty,
  id: string,
  receipt: PartyReceipt,
  draw: PartyDraw,
  now: number,
) {
  const active = p.active;
  if (!receipt || typeof receipt.attempt !== "string")
    throw new RoomError(status.badRequest, "Invalid round report");
  // An HTTP response can be lost after the final vote committed. A duplicate
  // must observe the new snapshot without applying any vote to this attempt.
  if (active?.attempt !== receipt.attempt) return;
  if (!active.provisioned)
    throw new RoomError(status.conflict, "Round is still being prepared");
  const vote = canonicalReceipt(p.players, active, receipt);
  const previous = active.reports[id];
  if (previous) {
    if (JSON.stringify(previous) !== JSON.stringify(vote))
      throw new RoomError(
        status.conflict,
        "Already reported a different result",
      );
    return;
  }
  active.reports[id] = vote;
  p.revision++;
  if ((votes(active).get(JSON.stringify(vote)) ?? 0) <= p.players.length / 2)
    return;

  applyResult(p, active, vote, draw, now);
}

function applyResult(
  p: StoredParty,
  active: Attempt,
  vote: PartyReceipt,
  draw: PartyDraw,
  now: number,
) {
  p.elapsedMs += vote.elapsedMs;
  p.roundScores = partyStandings(p.players, p.roundScores, vote.places);
  const { pick, round } = active;
  if (!partyRoundComplete(pick, { rounds: round, elapsedMs: p.elapsedMs })) {
    beginRound(p, pick, round + 1, draw);
    return;
  }
  p.results.push({
    gameId: pick.gameId,
    rounds: round,
    standings: p.roundScores,
  });
  p.scores = partyStandings(p.players, p.scores, p.roundScores);
  delete p.active;
  p.phase = p.remaining.length ? partyPhase.results : partyPhase.finished;
  selectChooser(p, now);
}

function selectChooser(p: StoredParty, now: number) {
  if (!p.config.trailingPicks || p.remaining.length <= 1) return;
  const last = Math.max(...p.scores.map((m) => m.place));
  const tied = p.scores.filter((m) => m.place === last);
  p.chooserId = tied[(p.results.length - 1) % tied.length]!.id;
  p.chooserUntil = now + CHOOSER_MS;
}

function nextGame(
  p: StoredParty,
  player: PartyMember,
  gameId: string,
  draw: PartyDraw,
  now: number,
) {
  if (p.phase !== partyPhase.results)
    throw new RoomError(status.conflict, "No game waiting");
  requireOnline(p);
  if (p.chooserId && p.chooserUntil && now < p.chooserUntil) {
    if (player.id !== p.chooserId)
      throw new RoomError(status.forbidden, "Waiting for the next pick");
  } else if (p.hostId !== player.id)
    throw new RoomError(status.forbidden, "Only the host can do this");
  const pick = p.remaining.find((m) => m.gameId === gameId);
  if (!pick || (!p.config.trailingPicks && pick !== p.remaining[0]))
    throw new RoomError(status.badRequest, "Choose the next available game");
  beginGame(p, pick, draw);
}

const groupCommands = new Set<PartyCommand["type"]>(["home", "ready"]);
const revisionCommands = new Set<PartyCommand["type"]>([
  "config",
  "start",
  "next",
  "lobby",
]);

/** Concurrent home picks and readiness votes share the same lobby generation.
 * Other edits require the exact revision shown to the player. */
function checkSelection(p: StoredParty, command: PartyCommand) {
  if (
    groupCommands.has(command.type) &&
    (!("lobbyGeneration" in command) ||
      command.lobbyGeneration !== p.lobbyGeneration)
  )
    throw new RoomError(
      status.conflict,
      "The group or settings changed. Review the Cup first.",
    );
  if (
    revisionCommands.has(command.type) &&
    (!("revision" in command) || command.revision !== p.revision)
  )
    throw new RoomError(
      status.conflict,
      "Party changed. Check the current selection.",
    );
}

function retry(
  p: StoredParty,
  command: Extract<PartyCommand, { type: "retry" }>,
  draw: PartyDraw,
) {
  if (!p.active || p.active.attempt !== command.attempt)
    throw new RoomError(status.conflict, "This round has ended");
  beginRound(p, p.active.pick, p.active.round, draw);
}

function act(
  p: StoredParty,
  player: PartyMember,
  command: PartyCommand,
  draw: PartyDraw,
  now: number,
) {
  function hostOnly(action: () => void) {
    if (p.hostId !== player.id)
      throw new RoomError(status.forbidden, "Only the host can do this");
    action();
  }
  switch (command.type) {
    case "config":
      return hostOnly(() => roster.configure(p, command));
    case "home":
      return roster.pickHome(p, player, command.pick);
    case "ready":
      return roster.setReady(p, player, command.ready);
    case "start":
      return hostOnly(() => start(p, draw));
    case "retry":
      return hostOnly(() => retry(p, command, draw));
    case "next":
      return nextGame(p, player, command.gameId, draw, now);
    case "lobby":
      return hostOnly(() => roster.returnToLobby(p));
    default:
      throw new RoomError(status.badRequest, "Unknown party action");
  }
}

/** Applies one validated transition to a transaction-private copy. */
export function updateParty(
  p: StoredParty,
  id: string,
  command: PartyCommand,
  draw: PartyDraw,
  now: number,
) {
  const renew = roster.visit(p, id, command, now);
  switch (command.type) {
    case "join":
    case "sync":
      return renew;
    case "leave":
      roster.leave(p, id, now);
      p.revision++;
      return true;
  }
  const player = p.players.find((m) => m.id === id);
  if (!player) throw new RoomError(status.forbidden, "The TV is display only");
  if (command.type === "report") {
    report(p, id, command.receipt, draw, now);
    return renew;
  }
  checkSelection(p, command);
  act(p, player, command, draw, now);
  p.revision++;
  return true;
}
