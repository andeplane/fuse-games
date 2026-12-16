import { RIDER_AVATAR_IDS, isRiderAvatarId } from "./avatar-id.js";
import {
  addPlayer,
  removePlayer,
  resetMatch,
  returnToLobby,
  setPlayerConnected,
  RIDER_COLORS,
  startMatch,
  sortedPlayers,
  type AvatarId,
  type GameState,
} from "./game.js";
import { BOT_ID_PREFIX } from "./bot-controller.js";
import { parseRoomSettings } from "./room-settings.js";
import {
  ACTION,
  BOT,
  JOIN,
  LEAVE,
  PRESENCE,
  SETTINGS,
  SPECTATOR,
  neutralControls,
  type Entry,
} from "./input-log.js";
import type { RoomState } from "./apply-tick.js";

export const RECLAIMABLE_PHASES = ["lobby", "roundOver", "matchOver"] as const;
/** How many named watchers a room lists beside its six seats. The room service admits them (`ROOM_SOCKETS` in `service/room-limits.ts`). */
export const MAX_SPECTATORS = 5;
export const reclaimable = (game: GameState): boolean =>
  (RECLAIMABLE_PHASES as readonly string[]).includes(game.phase);
/**
 * The colour a rider joining now gets: the lowest one no rider is wearing. There are twice as many colours as seats,
 * so a room the game would accept always has one free; the caller still handles the empty answer rather than seating a
 * rider with no colour. Riders claim seats lowest-first, so a room nobody recolours wears exactly the seat colours it
 * always did, in the same order.
 */
export function freeColor(game: Readonly<GameState>): string | undefined {
  const taken = new Set(sortedPlayers(game).map((player) => player.color));
  return RIDER_COLORS.find((color) => !taken.has(color));
}
/**
 * The head a rider asking for `wanted` gets: its own choice while no other rider wears it, otherwise the next free one
 * in `RIDER_AVATAR_IDS` order — every id but the AI's, so the robot is never handed to a person however early they
 * arrived (rules `fuse-p2p-51`). Bots are counted as wearing theirs, so `robot` also reads as taken while an AI sits,
 * but they are not subject to the rule themselves: several AI riders share the one head they are drawn with (ADR 027).
 */
export function repairedAvatar(
  game: Readonly<GameState>,
  wanted: AvatarId,
): AvatarId {
  const taken = new Set(sortedPlayers(game).map((player) => player.avatarId));
  // The AI's head is never given to a human, whether it was asked for or is merely the first one free: an AI wears it
  // and they all share it, so a rider in it is indistinguishable from one the moment the host adds an opponent.
  if (isRiderAvatarId(wanted) && !taken.has(wanted)) return wanted;
  return (
    RIDER_AVATAR_IDS.find((id) => !taken.has(id)) ??
    (isRiderAvatarId(wanted) ? wanted : RIDER_AVATAR_IDS[0]!)
  );
}

function pruneDisconnected(state: RoomState): void {
  for (const player of sortedPlayers(state.game))
    if (!player.connected) {
      removePlayer(state.game, player.id);
      state.folds.delete(player.id);
      state.bots.delete(player.id);
    }
  dropAbsentSpectators(state);
}
/** A watcher that is gone is dropped where a rider's seat would be freed: at a start, a rematch and a return to the lobby. */
function dropAbsentSpectators(state: RoomState): void {
  for (const [id, spectator] of state.spectators)
    if (!spectator.connected) state.spectators.delete(id);
}
/** Folds and bots for riders the game no longer seats (a lobby reset drops disconnected riders itself) would make every snapshot undecodable. */
function pruneOrphans(state: RoomState): void {
  for (const id of [...state.folds.keys()])
    if (!state.game.players.has(id)) state.folds.delete(id);
  for (const id of [...state.bots])
    if (!state.game.players.has(id)) state.bots.delete(id);
}
export function resetGestures(state: RoomState): void {
  for (const fold of state.folds.values()) fold.activeGesture = 0;
}

function applyJoin(
  state: RoomState,
  entry: Extract<Entry, { 2: typeof JOIN }>,
) {
  const game = state.game;
  const [, , , id, playerName, slot, avatarId, generation] = entry;
  // A member is a rider or a watcher, never both: it leaves the watching list first (`SPECTATOR leave`).
  if (state.spectators.has(id)) return;
  const existing = game.players.get(id);
  if (existing) {
    // A join for a rider the room already seats is its reconnection, and now also its rename: the name the
    // entry carries is the one it means to wear, and the seat, colour and head it holds are untouched. Unlike a
    // colour and a head, a name is not kept unique — two friends called Sam could always both be Sam, and the
    // colour and head are what tell riders apart. When a rename is allowed at all is `RoomRuntime`'s to say
    // (`seating.renameable`: the lobby, before this rider's READY); the fold takes whatever it is given.
    const wanted = playerName.trim();
    if (wanted) {
      existing.name = wanted;
      const historical = game.leaderboard.get(id);
      if (historical) historical.name = wanted;
    }
    setPlayerConnected(game, id, true);
    state.folds.set(id, { ...neutralControls(), generation });
    return;
  }
  // A seat no longer decides a colour or a head: both are the rider's own and unique in the room, so the join
  // takes the lowest free colour and repairs a head another rider already wears. The device says what it wants
  // with its own `COLOR` and `AVATAR` entries once it is seated, and those are repaired the same way.
  const color = freeColor(game);
  if (color === undefined) return;
  addPlayer(game, {
    id,
    name: playerName.trim(),
    slot,
    color,
    avatarId: repairedAvatar(game, avatarId),
    connected: true,
  });
  state.folds.set(id, { ...neutralControls(), generation });
}

function applyLeave(
  state: RoomState,
  entry: Extract<Entry, { 2: typeof LEAVE }>,
) {
  const game = state.game;
  const id = entry[3];
  // A watcher holds no seat and no simulation state, so leaving frees it outright in every phase.
  if (state.spectators.delete(id)) return;
  if (!game.players.has(id)) return;
  if (reclaimable(game)) {
    removePlayer(game, id);
    state.folds.delete(id);
    state.bots.delete(id);
  } else {
    setPlayerConnected(game, id, false);
    const fold = state.folds.get(id);
    if (fold) {
      Object.assign(fold, neutralControls());
      delete fold.away;
      delete fold.ready;
    }
  }
}

function applyPresence(
  state: RoomState,
  entry: Extract<Entry, { 2: typeof PRESENCE }>,
  author: string,
) {
  const game = state.game;
  const [, , , id, connected, generation] = entry;
  // Its own absence (`permitted`) is a step away: it stays in the room and in the game, present to both.
  const away = id === author && !connected;
  const spectator = state.spectators.get(id);
  if (spectator) {
    if (away) {
      spectator.connected = true;
      spectator.away = true;
    } else {
      spectator.connected = connected;
      delete spectator.away;
    }
    spectator.generation = generation;
    return;
  }
  if (!game.players.has(id) || state.bots.has(id)) return;
  setPlayerConnected(game, id, away || connected);
  state.folds.set(id, {
    ...neutralControls(),
    generation,
    ...(away ? { away: true as const } : {}),
  });
}

function applySpectator(
  state: RoomState,
  entry: Extract<Entry, { 2: typeof SPECTATOR }>,
) {
  const game = state.game;
  if (entry[3] === "leave") {
    state.spectators.delete(entry[4]);
    return;
  }
  const [, , , , id, watcherName, generation] = entry;
  const existing = state.spectators.get(id);
  if (existing) {
    existing.connected = true;
    existing.generation = generation;
    delete existing.away;
    return;
  }
  // A seat and the watching list are exclusive, and the list is capped: both are refused here so every replica refuses alike.
  if (game.players.has(id) || state.spectators.size >= MAX_SPECTATORS) return;
  state.spectators.set(id, {
    name: watcherName.trim(),
    connected: true,
    generation,
  });
}

function applySettings(
  state: RoomState,
  entry: Extract<Entry, { 2: typeof SETTINGS }>,
) {
  const game = state.game;
  const settings = parseRoomSettings(entry[3])!;
  state.settings = settings;
  for (const fold of state.folds.values()) delete fold.ready;
  if (game.phase === "lobby") game.settings = settings;
}

function applyAction(
  state: RoomState,
  entry: Extract<Entry, { 2: typeof ACTION }>,
) {
  const game = state.game;
  const [, , , action, matchId] = entry;
  if (action !== "lobby" && reclaimable(game)) pruneDisconnected(state);
  if (action === "lobby") {
    const tick = game.tick;
    returnToLobby(game, matchId);
    game.tick = tick;
    pruneOrphans(state);
    dropAbsentSpectators(state);
  } else if (action === "start") {
    game.settings = state.settings;
    startMatch(game);
  } else {
    game.settings = state.settings;
    resetMatch(game, matchId);
  }
  resetGestures(state);
  for (const fold of state.folds.values()) delete fold.ready;
}

function applyBot(state: RoomState, entry: Extract<Entry, { 2: typeof BOT }>) {
  const game = state.game;
  if (entry[3] === "add") {
    const [, , , , id, botName, slot] = entry;
    // The same exclusivity JOIN and SPECTATOR keep: a seat and the watching list never hold one id. A bot id is
    // server-issued nowhere, so only a modified peer could list one as a watcher, and a state with both would
    // fold on every replica and then fail every snapshot decode, which nothing in the room could recover from.
    if (
      !id.startsWith(BOT_ID_PREFIX) ||
      state.spectators.has(id) ||
      game.leaderboard.size >= 128
    )
      return;
    // An AI takes the lowest free colour like anyone else, and always wears the head it is drawn with: several
    // AI riders share `robot` (ADR 027), and it reads as taken to the humans in the room while one of them sits.
    const color = freeColor(game);
    if (color === undefined) return;
    addPlayer(game, {
      id,
      name: botName,
      slot,
      color,
      avatarId: "robot",
      connected: true,
    });
    state.bots.add(id);
  } else if (state.bots.has(entry[4]) && reclaimable(game)) {
    removePlayer(game, entry[4]);
    state.bots.delete(entry[4]);
    state.folds.delete(entry[4]);
  }
}

/** Every management entry is applied defensively: an inapplicable entry is a no-op on every replica alike. */
export function applyManagement(
  state: RoomState,
  entry: Entry,
  author: string,
): void {
  try {
    switch (entry[2]) {
      case JOIN:
        return applyJoin(state, entry);
      case LEAVE:
        return applyLeave(state, entry);
      case PRESENCE:
        return applyPresence(state, entry, author);
      case SPECTATOR:
        return applySpectator(state, entry);
      case SETTINGS:
        return applySettings(state, entry);
      case ACTION:
        return applyAction(state, entry);
      case BOT:
        return applyBot(state, entry);
      default:
        return;
    }
  } catch {
    /* A rejected transition leaves the state untouched; game.ts validates before mutating. */
  }
}
