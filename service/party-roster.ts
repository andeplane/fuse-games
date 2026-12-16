import { status } from "./party-status.js";
import { RoomError } from "fuse-network-be";
import {
  defaultPlaylist,
  partyPhase,
  validPartyConfig,
  validPick,
  PARTY_CAPACITY,
  wireField,
  type PartyCommand,
  type PartyMember,
  type PartyPick,
} from "fuse-network-protocol";
import { validPlayerName } from "fuse-platform/player-name";
import type { StoredParty } from "./party-state.js";

export const PARTY_LIFETIME_MS = 30 * 60_000;
const OFFLINE_MS = 36_000;
const RESERVE_SEAT_MS = 120_000;
const RENEW_MS = 16_000;

type Guest = Pick<PartyMember, "id" | "name">;
const lobbyConfig = (players: number) => ({
  picks: defaultPlaylist(Math.max(2, players)),
  homePicks: false,
  shared: false,
  trailingPicks: false,
});

const member = ({ id, name }: Guest, slot: number): PartyMember => ({
  id,
  name,
  slot,
  online: true,
  ready: false,
});

export function createParty(
  code: string,
  { id, name }: Guest,
  now: number,
): StoredParty {
  if (!validPlayerName(name))
    throw new RoomError(status.badRequest, "Choose a player name");
  return {
    version: 1,
    expiresAt: now + PARTY_LIFETIME_MS,
    code,
    revision: 1,
    lobbyGeneration: 1,
    hostId: id,
    seen: { [id]: now },
    tvOnline: false,
    players: [{ ...member({ id, name }, 0), ready: true }],
    config: lobbyConfig(2),
    phase: partyPhase.lobby,
    remaining: [],
    results: [],
    scores: [],
    roundScores: [],
    elapsedMs: 0,
  };
}

export function requireLobby(
  phase: StoredParty["phase"],
): asserts phase is "lobby" {
  if (phase !== partyPhase.lobby)
    throw new RoomError(status.conflict, "Cup already started");
}
function resetReady(p: StoredParty) {
  p.lobbyGeneration++;
  for (const player of p.players) player.ready = player.id === p.hostId;
}
function refreshRoster(p: StoredParty) {
  // Keep the host's playlist visible so they can fix incompatible games.
  for (const player of p.players)
    if (player.home && !validPick(player.home, Math.max(2, p.players.length)))
      delete player.home;
  resetReady(p);
}

function adjustDefaults(p: StoredParty, oldCount: number) {
  const previous = defaultPlaylist(Math.max(2, oldCount));
  const next = defaultPlaylist(Math.max(2, p.players.length));
  // Only update the untouched starter lineup. A saved or edited Cup keeps its counts.
  if (JSON.stringify(p.config.picks) === JSON.stringify(previous))
    p.config.picks = next;
  refreshRoster(p);
}

function joinPlayer(p: StoredParty, guest: Guest & { abandoned: boolean }) {
  const { id, name } = guest;
  requireLobby(p.phase);
  if (!validPlayerName(name))
    throw new RoomError(status.badRequest, "Choose a player name");
  const previous = p.players.length;
  if (guest.abandoned) {
    for (const player of p.players) delete p.seen[player.id];
    p.players = [];
    p.hostId = id;
  }
  if (p.players.length >= PARTY_CAPACITY)
    throw new RoomError(status.conflict, "Party full");
  let slot = 0;
  while (p.players.some((m) => m.slot === slot)) slot++;
  p.players.push(member(guest, slot));
  adjustDefaults(p, previous);
}
function seat(
  p: StoredParty,
  guest: Guest & { display: boolean; abandoned: boolean },
) {
  const { id, display } = guest;
  if (!wireField.isBoolean(display))
    throw new RoomError(status.badRequest, "Invalid party role");
  const seated = p.players.some((m) => m.id === id);
  if (seated || p.tvId === id) {
    if (display !== (p.tvId === id))
      throw new RoomError(status.conflict, "Device role is already set");
    return;
  }
  if (display) {
    if (p.tvId)
      throw new RoomError(status.conflict, "A display is already connected");
    requireLobby(p.phase);
    p.tvId = id;
    p.tvOnline = true;
  } else joinPlayer(p, guest);
  p.revision++;
}
/** Membership survives child rooms. A returning former host has no old management lease. */
export function presence(p: StoredParty, now: number) {
  const online = (id: string) => (p.seen[id] ?? -Infinity) > now - OFFLINE_MS;
  for (const player of p.players) {
    if (player.online === online(player.id)) continue;
    player.online = !player.online;
    player.ready = player.online && player.id === p.hostId;
    p.revision++;
  }
  const tvOnline = !!p.tvId && online(p.tvId);
  if (p.tvOnline !== tvOnline) {
    p.tvOnline = tvOnline;
    p.revision++;
  }
  const successor = p.players.find((m) => m.online);
  if (successor && !p.players.some((m) => m.id === p.hostId && m.online)) {
    p.hostId = successor.id;
    successor.ready = true;
    p.revision++;
  }
}

function releaseSeat(p: StoredParty, id: string, now: number) {
  if (p.tvId === id) delete p.tvId;
  else if (p.players.length > 1) {
    p.players = p.players.filter((m) => m.id !== id);
    if (p.hostId === id) p.hostId = p.players[0]!.id;
    adjustDefaults(p, p.players.length + 1);
  } else p.expiresAt = now;
}

export function leave(p: StoredParty, id: string, now: number) {
  delete p.seen[id];
  if (p.phase === partyPhase.lobby) releaseSeat(p, id, now);
  presence(p, now);
}

/** Lobby slots are reusable after a grace period. Never silently change the
 * electorate of a playing Cup, even when the last remaining voter is alone. */
function releaseLobbySlots(p: StoredParty, id: string, now: number): boolean {
  if (p.phase !== partyPhase.lobby) return false;
  const stale = (key: string) =>
    key !== id && (p.seen[key] ?? -Infinity) <= now - RESERVE_SEAT_MS;
  const previous = p.players.length;
  const keep = p.players.filter((m) => !stale(m.id));
  if (keep.length && keep.length !== previous) {
    p.players = keep;
    if (!keep.some((m) => m.id === p.hostId)) p.hostId = keep[0]!.id;
    adjustDefaults(p, previous);
    p.revision++;
  }
  if (p.tvId && stale(p.tvId)) {
    delete p.tvId;
    p.revision++;
  }
  for (const key of Object.keys(p.seen))
    if (!isMember(p, key)) delete p.seen[key];
  // A TV polling alone needs a valid roster. Only a new human joining can
  // replace the last stale seats and take the host role in the same transaction.
  return keep.length === 0;
}

export function isMember(p: StoredParty, id: string) {
  return id === p.tvId || p.players.some((m) => m.id === id);
}

export function visit(
  p: StoredParty,
  id: string,
  command: PartyCommand,
  now: number,
) {
  const abandoned = releaseLobbySlots(p, id, now);
  if (command.type === "join")
    seat(p, { id, name: command.name, display: command.display, abandoned });
  if (!isMember(p, id))
    throw new RoomError(status.forbidden, "Join the party first");
  // Renew only periodically. A switch or result already wakes all parked requests.
  // Idle clients poll every twelve seconds. Renew on the second poll and
  // leave another full poll before the 36-second offline threshold.
  const renew = p.seen[id] === undefined || now - p.seen[id]! >= RENEW_MS;
  if (renew) {
    p.seen[id] = now;
    p.expiresAt = now + PARTY_LIFETIME_MS;
  }
  presence(p, now);

  return renew;
}

export function configure(
  p: StoredParty,
  command: Extract<PartyCommand, { type: "config" }>,
) {
  requireLobby(p.phase);
  if (
    (command.clearHomes !== undefined &&
      !wireField.isBoolean(command.clearHomes)) ||
    !validPartyConfig(command.config, Math.max(2, p.players.length))
  )
    throw new RoomError(status.badRequest, "Invalid party settings");
  p.config = command.config;
  for (const m of p.players)
    if (
      command.clearHomes ||
      !p.config.homePicks ||
      !p.config.picks.some((pick) => pick.gameId === m.home?.gameId)
    )
      delete m.home;
  resetReady(p);
}

export function pickHome(p: StoredParty, player: PartyMember, pick: PartyPick) {
  const id = player.id;
  requireLobby(p.phase);
  if (
    !p.config.homePicks ||
    !validPick(pick, Math.max(2, p.players.length)) ||
    !p.config.picks.some((entry) => entry.gameId === pick.gameId)
  )
    throw new RoomError(status.badRequest, "Select an available game");
  if (p.players.some((m) => m.id !== id && m.home?.gameId === pick.gameId))
    throw new RoomError(status.conflict, "That game has already been picked");
  player.home = pick;
  player.ready = player.id === p.hostId;
}

export function setReady(p: StoredParty, player: PartyMember, ready: boolean) {
  requireLobby(p.phase);
  if (player.id === p.hostId)
    throw new RoomError(status.conflict, "The host starts the Cup");
  if (!wireField.isBoolean(ready))
    throw new RoomError(status.badRequest, "Invalid ready state");
  if (ready && p.config.homePicks && !player.home)
    throw new RoomError(status.conflict, "Choose a home game first");
  player.ready = ready;
}

export function returnToLobby(p: StoredParty) {
  p.phase = partyPhase.lobby;
  p.results = [];
  p.scores = [];
  p.roundScores = [];
  p.remaining = [];
  p.elapsedMs = 0;
  delete p.active;
  delete p.chooserId;
  delete p.chooserUntil;
  const previous = p.players.length;
  p.players = p.players.filter((m) => m.online);
  if (!p.tvOnline) delete p.tvId;
  for (const key of Object.keys(p.seen))
    if (!isMember(p, key)) delete p.seen[key];
  adjustDefaults(p, previous);
}
