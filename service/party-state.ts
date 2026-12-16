import { createHmac } from "node:crypto";
import { peerId, RoomError, validCode, validToken } from "fuse-network-be";
import { validPlayerName } from "fuse-platform/player-name";
import {
  defaultPlaylist,
  partyRoundComplete,
  partySlots,
  partyStandings,
  validPartyConfig,
  validPick,
  type PartyAssignment,
  type PartyCommand,
  type PartyMember,
  type PartyPick,
  type PartyReceipt,
  type PartySnapshot,
  type PartyStanding,
} from "fuse-network-protocol";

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

export const PARTY_LIFETIME_MS = 30 * 60_000;
const OFFLINE_MS = 36_000;
const CAPACITY = 5;
const lobbyConfig = (players: number) => ({
  picks: defaultPlaylist(Math.max(2, players)),
  homePicks: false,
  shared: false,
  trailingPicks: false,
});

const member = (id: string, name: string, slot: number): PartyMember => ({
  id,
  name,
  slot,
  online: true,
  ready: false,
});

export function createParty(
  code: string,
  id: string,
  name: string,
  now: number,
): StoredParty {
  if (!validPlayerName(name)) throw new RoomError(400, "Choose a player name");
  return {
    version: 1,
    expiresAt: now + PARTY_LIFETIME_MS,
    code,
    revision: 1,
    lobbyGeneration: 1,
    hostId: id,
    seen: { [id]: now },
    tvOnline: false,
    players: [{ ...member(id, name, 0), ready: true }],
    config: lobbyConfig(2),
    phase: "lobby",
    remaining: [],
    results: [],
    scores: [],
    roundScores: [],
    elapsedMs: 0,
  };
}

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

function votes(active: Attempt) {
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

function lobby(p: StoredParty) {
  if (p.phase !== "lobby") throw new RoomError(409, "Cup already started");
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
function seat(
  p: StoredParty,
  id: string,
  name: string,
  display: boolean,
  abandoned: boolean,
) {
  const seated = p.players.some((m) => m.id === id);
  if (seated || p.tvId === id) {
    if (display !== (p.tvId === id))
      throw new RoomError(409, "Device role is already set");
    return;
  }
  if (display) {
    if (p.tvId) throw new RoomError(409, "A display is already connected");
    lobby(p);
    p.tvId = id;
    p.tvOnline = true;
  } else {
    lobby(p);
    if (!validPlayerName(name))
      throw new RoomError(400, "Choose a player name");
    const previous = p.players.length;
    if (abandoned) {
      for (const player of p.players) delete p.seen[player.id];
      p.players = [];
      p.hostId = id;
    }
    if (p.players.length >= CAPACITY) throw new RoomError(409, "Party full");
    let slot = 0;
    while (p.players.some((m) => m.slot === slot)) slot++;
    p.players.push(member(id, name, slot));
    adjustDefaults(p, previous);
  }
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

function beginRound(
  p: StoredParty,
  pick: PartyPick,
  round: number,
  draw: PartyDraw,
) {
  p.phase = "playing";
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
    throw new RoomError(409, "Wait for everyone to reconnect");
  if (p.config.shared && !p.tvOnline)
    throw new RoomError(409, "Connect the TV first");
}

function start(p: StoredParty, draw: PartyDraw) {
  lobby(p);
  if (p.players.length < 2) throw new RoomError(409, "Invite another player");
  if (!validPartyConfig(p.config, p.players.length))
    throw new RoomError(409, "Adjust the playlist for this group");
  requireOnline(p);
  if (p.players.some((m) => !m.ready))
    throw new RoomError(409, "Wait for everyone to be ready");
  if (p.config.homePicks && p.players.some((m) => !m.home))
    throw new RoomError(409, "Everyone needs a home game");
  p.remaining = p.config.picks.map((pick) =>
    p.config.homePicks
      ? (p.players.find((m) => m.home?.gameId === pick.gameId)?.home ?? pick)
      : pick,
  );
  p.scores = partyStandings(p.players, [], []);
  const first = p.config.trailingPicks
    ? Number.parseInt(draw.attempt.slice(0, 8), 16) % p.remaining.length
    : 0;
  beginGame(p, p.remaining[first]!, draw);
}

/** Canonicalize participant order and reject partial or impossible result vectors. */
function canonicalReceipt(
  players: PartyMember[],
  active: Attempt,
  receipt: PartyReceipt,
): PartyReceipt {
  if (!receipt || receipt.attempt !== active.attempt)
    throw new RoomError(409, "This round has ended");
  if (
    !Number.isSafeInteger(receipt.elapsedMs) ||
    receipt.elapsedMs < 1 ||
    receipt.elapsedMs > 3_600_000 ||
    !Array.isArray(receipt.places) ||
    receipt.places.length !== players.length
  )
    throw new RoomError(400, "Invalid round result");
  const places = players.map(({ id }) => {
    const place = receipt.places.find((m) => m?.id === id)?.place;
    if (
      typeof place !== "number" ||
      !Number.isSafeInteger(place) ||
      place < 1 ||
      place > players.length
    )
      throw new RoomError(400, "Invalid round places");
    return { id, place };
  });
  if (!places.some((m) => m.place === 1))
    throw new RoomError(400, "Missing first place");
  return { attempt: active.attempt, elapsedMs: receipt.elapsedMs, places };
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
    throw new RoomError(400, "Invalid round report");
  // An HTTP response can be lost after the final vote committed. A duplicate
  // must observe the new snapshot without applying any vote to this attempt.
  if (active?.attempt !== receipt.attempt) return;
  if (!active.provisioned)
    throw new RoomError(409, "Round is still being prepared");
  const vote = canonicalReceipt(p.players, active, receipt);
  const previous = active.reports[id];
  if (previous) {
    if (JSON.stringify(previous) !== JSON.stringify(vote))
      throw new RoomError(409, "Already reported a different result");
    return;
  }
  active.reports[id] = vote;
  p.revision++;
  if ((votes(active).get(JSON.stringify(vote)) ?? 0) <= p.players.length / 2)
    return;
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
  p.phase = p.remaining.length ? "results" : "finished";
  if (p.config.trailingPicks && p.remaining.length > 1) {
    const last = Math.max(...p.scores.map((m) => m.place));
    const tied = p.scores.filter((m) => m.place === last);
    p.chooserId = tied[(p.results.length - 1) % tied.length]!.id;
    p.chooserUntil = now + 10_000;
  }
}

function leave(p: StoredParty, id: string, now: number) {
  delete p.seen[id];
  if (p.phase === "lobby") {
    if (p.tvId === id) delete p.tvId;
    else if (p.players.length > 1) {
      p.players = p.players.filter((m) => m.id !== id);
      if (p.hostId === id) p.hostId = p.players[0]!.id;
      adjustDefaults(p, p.players.length + 1);
    } else p.expiresAt = now;
  }
  presence(p, now);
}

/** Lobby slots are reusable after a grace period. Never silently change the
 * electorate of a playing Cup, even when the last remaining voter is alone. */
function releaseLobbySlots(p: StoredParty, id: string, now: number): boolean {
  if (p.phase !== "lobby") return false;
  const stale = (key: string) =>
    key !== id && (p.seen[key] ?? -Infinity) <= now - 120_000;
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

const hostOnly = (p: StoredParty, id: string) => {
  if (id !== p.hostId) throw new RoomError(403, "Only the host can do this");
};

export function isMember(p: StoredParty, id: string) {
  return id === p.tvId || p.players.some((m) => m.id === id);
}

/** Applies one validated transition to a transaction-private copy. */
export function updateParty(
  p: StoredParty,
  id: string,
  command: PartyCommand,
  draw: PartyDraw,
  now: number,
) {
  const abandoned = releaseLobbySlots(p, id, now);
  if (command.type === "join") {
    if (typeof command.display !== "boolean")
      throw new RoomError(400, "Invalid party role");
    seat(p, id, command.name, command.display, abandoned);
  }
  if (!isMember(p, id)) throw new RoomError(403, "Join the party first");
  // Renew only periodically. A switch or result already wakes all parked requests.
  // Idle clients poll every twelve seconds. Renew on the second poll and
  // leave another full poll before the 36-second offline threshold.
  const renew = p.seen[id] === undefined || now - p.seen[id]! >= 16_000;
  if (renew) {
    p.seen[id] = now;
    p.expiresAt = now + PARTY_LIFETIME_MS;
  }
  presence(p, now);
  if (command.type === "join" || command.type === "sync") return renew;
  if (command.type === "leave") {
    leave(p, id, now);
    p.revision++;
    return true;
  }
  const player = p.players.find((m) => m.id === id);
  if (!player) throw new RoomError(403, "The TV is display only");
  if (
    (command.type === "home" || command.type === "ready") &&
    command.lobbyGeneration !== p.lobbyGeneration
  )
    throw new RoomError(
      409,
      "The group or settings changed. Review the Cup first.",
    );
  if (
    ["config", "start", "next", "lobby"].includes(command.type) &&
    (!("revision" in command) || command.revision !== p.revision)
  )
    throw new RoomError(409, "Party changed. Check the current selection.");
  switch (command.type) {
    case "config": {
      hostOnly(p, id);
      lobby(p);
      if (
        (command.clearHomes !== undefined &&
          typeof command.clearHomes !== "boolean") ||
        !validPartyConfig(command.config, Math.max(2, p.players.length))
      )
        throw new RoomError(400, "Invalid party settings");
      p.config = command.config;
      for (const m of p.players)
        if (
          command.clearHomes ||
          !p.config.homePicks ||
          !p.config.picks.some((pick) => pick.gameId === m.home?.gameId)
        )
          delete m.home;
      resetReady(p);
      break;
    }
    case "home": {
      lobby(p);
      const pick = command.pick;
      if (
        !p.config.homePicks ||
        !validPick(pick, Math.max(2, p.players.length)) ||
        !p.config.picks.some((entry) => entry.gameId === pick.gameId)
      )
        throw new RoomError(400, "Select an available game");
      if (p.players.some((m) => m.id !== id && m.home?.gameId === pick.gameId))
        throw new RoomError(409, "That game has already been picked");
      player.home = pick;
      player.ready = player.id === p.hostId;
      break;
    }
    case "ready": {
      lobby(p);
      if (id === p.hostId) throw new RoomError(409, "The host starts the Cup");
      if (typeof command.ready !== "boolean")
        throw new RoomError(400, "Invalid ready state");
      if (command.ready && p.config.homePicks && !player.home)
        throw new RoomError(409, "Choose a home game first");
      player.ready = command.ready;
      break;
    }
    case "start":
      hostOnly(p, id);
      start(p, draw);
      break;
    case "retry":
      hostOnly(p, id);
      if (!p.active || p.active.attempt !== command.attempt)
        throw new RoomError(409, "This round has ended");
      beginRound(p, p.active.pick, p.active.round, draw);
      break;
    case "next": {
      if (p.phase !== "results") throw new RoomError(409, "No game waiting");
      requireOnline(p);
      if (p.chooserId && p.chooserUntil && now < p.chooserUntil) {
        if (id !== p.chooserId)
          throw new RoomError(403, "Waiting for the next pick");
      } else hostOnly(p, id);
      const pick = p.remaining.find((m) => m.gameId === command.gameId);
      if (!pick || (!p.config.trailingPicks && pick !== p.remaining[0]))
        throw new RoomError(400, "Choose the next available game");
      beginGame(p, pick, draw);
      break;
    }
    case "lobby": {
      hostOnly(p, id);
      p.phase = "lobby";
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
      break;
    }
    case "report":
      report(p, id, command.receipt, draw, now);
      return renew;
    default:
      throw new RoomError(400, "Unknown party action");
  }
  p.revision++;
  return true;
}

const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const validId = (id: string) =>
  typeof id === "string" && /^[a-f0-9]{24}$/.test(id);
function validStored(p: StoredParty, code: string) {
  if (
    !p ||
    p.code !== code ||
    p.version !== 1 ||
    !positive(p.revision) ||
    !positive(p.lobbyGeneration) ||
    p.lobbyGeneration > p.revision ||
    !Number.isSafeInteger(p.expiresAt) ||
    !Array.isArray(p.players) ||
    !p.players.length ||
    p.players.length > CAPACITY ||
    !(p.phase === "lobby"
      ? [2, 3, 4, 5].some((n) => validPartyConfig(p.config, n))
      : validPartyConfig(p.config, p.players.length)) ||
    !["lobby", "playing", "results", "finished"].includes(p.phase)
  )
    return false;
  const players = new Set(p.players.map((m) => m.id));
  const n = players.size;
  const eligible = (pick: PartyPick) =>
    validPick(pick, Math.max(2, n)) &&
    p.config.picks.some((item) => item.gameId === pick.gameId);
  if (
    n !== p.players.length ||
    !players.has(p.hostId) ||
    new Set(p.players.map((m) => m.slot)).size !== n ||
    !p.players.every(
      (m) =>
        validId(m.id) &&
        validPlayerName(m.name) &&
        Number.isInteger(m.slot) &&
        m.slot >= 0 &&
        m.slot < CAPACITY &&
        typeof m.online === "boolean" &&
        typeof m.ready === "boolean" &&
        (!m.home || eligible(m.home)),
    ) ||
    typeof p.tvOnline !== "boolean" ||
    (p.tvId !== undefined && (!validId(p.tvId) || players.has(p.tvId))) ||
    !p.seen ||
    Array.isArray(p.seen) ||
    typeof p.seen !== "object" ||
    !Object.entries(p.seen).every(
      ([id, at]) => isMember(p, id) && Number.isSafeInteger(at),
    )
  )
    return false;
  const standings = (rows: PartyStanding[]) =>
    Array.isArray(rows) &&
    rows.length === n &&
    new Set(rows.map((r) => r.id)).size === n &&
    rows.every(
      (r) =>
        players.has(r.id) &&
        positive(r.place) &&
        r.place <= n &&
        Number.isSafeInteger(r.points) &&
        r.points >= 0,
    );
  if (
    !Array.isArray(p.remaining) ||
    !p.remaining.every(eligible) ||
    !Array.isArray(p.results) ||
    !p.results.every((r) => positive(r.rounds) && standings(r.standings)) ||
    !Array.isArray(p.roundScores) ||
    (p.roundScores.length && !standings(p.roundScores)) ||
    !Array.isArray(p.scores) ||
    (p.phase === "lobby" ? p.scores.length : !standings(p.scores)) ||
    !Number.isSafeInteger(p.elapsedMs) ||
    p.elapsedMs < 0 ||
    !!p.active !== (p.phase === "playing") ||
    (p.chooserId !== undefined &&
      (!players.has(p.chooserId) || !Number.isSafeInteger(p.chooserUntil)))
  )
    return false;
  const games = [
    ...p.remaining,
    ...p.results,
    ...(p.active ? [p.active.pick] : []),
  ].map((g) => g.gameId);
  if (
    games.length !== (p.phase === "lobby" ? 0 : p.config.picks.length) ||
    new Set(games).size !== games.length ||
    !games.every((game) => p.config.picks.some((m) => m.gameId === game))
  )
    return false;
  const a = p.active;
  if (!a) return true;
  if (
    !players.has(a.hostId) ||
    !validCode(a.code) ||
    !validToken(a.secret) ||
    !/^[a-f0-9]{32}$/.test(a.attempt) ||
    !positive(a.round) ||
    typeof a.provisioned !== "boolean" ||
    !eligible(a.pick) ||
    !a.reports ||
    typeof a.reports !== "object" ||
    Array.isArray(a.reports) ||
    (!a.provisioned && Object.keys(a.reports).length > 0)
  )
    return false;
  return Object.entries(a.reports).every(
    ([id, r]) =>
      players.has(id) &&
      JSON.stringify(canonicalReceipt(p.players, a, r)) === JSON.stringify(r),
  );
}

export function parseStoredParty(
  raw: unknown,
  code: string,
): StoredParty | undefined {
  if (raw === undefined) return;
  if (
    raw &&
    typeof raw === "object" &&
    "payload" in raw &&
    typeof raw.payload === "string" &&
    raw.payload.length <= 64_000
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
