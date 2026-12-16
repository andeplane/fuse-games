import {
  type DecodedSnapshot,
  type Frame as NetFrame,
  type RollbackGame,
  type RulesMismatchText,
  type Seat,
  type Stage,
  type World,
} from "fuse-netcode";
import {
  BOT_NAMES,
  MAX_SPECTATORS,
  RULES,
  applyTick,
  createRoomState,
  hashRoomState,
  type RoomState,
  type Spectator,
} from "../engine/apply-tick.js";
import {
  BOT_ID_PREFIX,
  BotController,
  botDisplayName,
} from "../engine/bot-controller.js";
import { encodeRoom, decodeRoom } from "../engine/codec/room-checkpoint.js";
import { PRESS, isEntry, type Entry } from "../engine/input-log.js";
import { MAX_RIDER_NAME, seatRiderName } from "../engine/rider-name.js";
import {
  parseRoomSettings,
  type RoomSettings,
} from "../engine/room-settings.js";
import { stepsPerTick } from "../engine/game.js";
import { MAX_STEPS_PER_TICK } from "../engine/tick-driver.js";
import { MAX_PLAYERS, SOLO_RIDERS } from "../engine/tuning.js";
import { toView, type GameEvent, type WorldView } from "../engine/view.js";
import type { PlayerState } from "../engine/state.js";
import { isAvatarId } from "../engine/avatar-id.js";

/**
 * What a rules mismatch tells each side. Reloading only helps the page that is behind, so only its lines say "reload this
 * page", which the header turns into a reload button. `staleRoom` and `replyToNewer` are for the page that is current
 * and stuck: "start a new room" keeps them on screen verbatim (the boot card would otherwise swap in its network hint)
 * without offering a reload that does nothing. `staleRider` is a passing notice on a page that has nothing to do.
 */
export const RULES_MISMATCH = {
  stale: "This page is out of date — reload this page",
  staleRider: "A rider is on an older game version — they must reload",
  staleRoom:
    "This room is on an older game version — start a new room, or have its riders reload",
  unknown: "A rider is on a different game version — reload this page",
  replyToStale: "This room runs a newer game version — reload this page",
  replyToNewer: "This room is on an older game version — start a new room",
  replyToUnknown: "This room runs a different game version — reload this page",
} as const satisfies RulesMismatchText;

/** Said when a rename comes too late: the rider is ready, or the round has started. Shared with `text` below. */
const RENAME_SETTLED = "Change your name before you are ready";

/** A watcher as a screen sees it: named and present or not, with no seat, colour or score of its own. */
export interface SpectatorView {
  id: string;
  name: string;
  connected: boolean;
}
/** What Fuse Riders' screen reads: the engine's view, and the room's watching list beside it (room state, not game state). */
export type FuseView = WorldView & {
  spectators: SpectatorView[];
  readyPlayers: string[];
};

/** An away member (`Fold.away`) is present to the game but not to the netcode: nothing waits on it and nobody judges its silence. */
const seatOf = (state: RoomState, player: PlayerState): Seat => {
  const fold = state.folds.get(player.id);
  return {
    id: player.id,
    name: player.name,
    slot: player.slot,
    avatarId: player.avatarId,
    connected: player.connected === true && fold?.away !== true,
    bot: state.bots.has(player.id),
    generation: fold?.generation,
    ...(fold?.away ? { away: true } : {}),
  };
};
const watcherOf = (id: string, spectator: Spectator): Seat => ({
  id,
  name: spectator.name,
  slot: -1,
  connected: spectator.connected && spectator.away !== true,
  bot: false,
  watcher: true,
  generation: spectator.generation,
  ...(spectator.away ? { away: true } : {}),
});
/** Riders in the game's order, then the watchers. */
const members = (state: RoomState): Seat[] => [
  ...[...state.game.players.values()].map((player) => seatOf(state, player)),
  ...[...state.spectators].map(([id, spectator]) => watcherOf(id, spectator)),
];
const STAGES: Partial<Record<string, Stage>> = {
  lobby: "lobby",
  roundOver: "between",
  matchOver: "over",
};

/** Fuse Riders behind the netcode's contract: its engine folds the log, the netcode does the rest. */
export const fuseGame: RollbackGame<
  RoomState,
  Entry,
  FuseView,
  GameEvent,
  RoomSettings
> = {
  id: "fuse-riders",
  rules: RULES,
  isEntry,
  ordinal: (entry) => (entry[2] === PRESS ? entry[3] : undefined),
  createRoom: createRoomState,
  createTicker() {
    const bots = new BotController();
    return (state, creatorId, streams) =>
      applyTick(state, creatorId, streams, bots);
  },
  scope: (state) => ({ matchId: state.game.matchId, round: state.game.round }),
  clock: (state) => state.game.tick,
  steps: (state) => stepsPerTick(state.game, state.bots),
  maxSteps: MAX_STEPS_PER_TICK,
  view: (state) => ({
    ...toView(state.game),
    readyPlayers: [...state.folds]
      .filter(([, fold]) => fold.ready)
      .map(([id]) => id)
      .sort(),
    spectators: [...state.spectators]
      .map(([id, watcher]) => ({
        id,
        name: watcher.name,
        connected: watcher.connected,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
  }),
  hash: hashRoomState,
  checkpoint: {
    leading: 4,
    encode: encodeRoom,
    decode: decodeRoom,
  },
  members,
  seat(state, id) {
    const player = state.game.players.get(id);
    if (player) return seatOf(state, player);
    const spectator = state.spectators.get(id);
    return spectator && watcherOf(id, spectator);
  },
  stage: (state) => STAGES[state.game.phase] ?? "running",
  settings: (state) => state.settings,
  matchSettings: (state) => state.game.settings,
  seating: {
    capacity: MAX_PLAYERS,
    maxWatchers: MAX_SPECTATORS,
    seatName: seatRiderName,
    /**
     * A rider may rename itself while it is still deciding: in the lobby, and before its own READY. READY is what
     * settles an identity for the round, and it is the same line the head and colour buttons leave on, so a rider
     * either has all of its choices or none of them. Un-readying opens them again.
     */
    renameable: (state, id) =>
      state.game.phase !== "lobby" || state.folds.get(id)?.ready
        ? RENAME_SETTLED
        : undefined,
    isAvatar: isAvatarId,
    defaultAvatar: "fox",
    parseSettings: parseRoomSettings,
    soloSettings: (settings) => ({
      ...settings,
      mode: "devices",
      weights: { ...settings.weights },
    }),
    sharedScreen: (settings) => settings.mode === "shared",
    botId(state, pending) {
      let number = 1;
      while (
        state.game.leaderboard.has(`${BOT_ID_PREFIX}${number}`) ||
        pending.has(`${BOT_ID_PREFIX}${number}`)
      )
        number++;
      return `${BOT_ID_PREFIX}${number}`;
    },
    botName: (slot) => botDisplayName(BOT_NAMES[slot]!),
    solo: { name: "You", bots: SOLO_RIDERS - 1 },
  },
  text: {
    // No number: the room lets a solo rider drop and add rivals.
    solo: "Solo · you against the AI riders",
    connected: "Connected · direct game link",
    preparing: "Connected · preparing the room",
    waitingForGame: "Connected · waiting for the game",
    waitingFor: "Waiting for {name}",
    lagging: "Connected · {name} lagging",
    waitingForDisplay: "Waiting for a display",
    recovering: "Recovering the room from {who} — {peer}",
    recoverFromOne: "a rider",
    recoverFromAll: "the riders",
    waitingForHost: "Waiting for the game — {peer}",
    loading: "Waiting for the game to load",
    hostOnly: "Only the host can manage the room",
    invalidSettings: "Invalid settings",
    matchRunning: "A match is already running",
    needTwo: "Two riders are needed to start",
    rematchLater: "Rematch is available after the match ends",
    full: `Room is full (${MAX_PLAYERS} players)`,
    fullWithBots: `Room is full (${MAX_PLAYERS} players including AI)`,
    botNotFound: "AI rider not found",
    botBetweenRounds: "Remove AI between rounds or return to menu",
    kickGone: "That rider has already left",
    kickBot: "Remove AI riders with their own button",
    kickBetweenRounds: "Remove riders between rounds or return to menu",
    kickInRound: "That rider is in the round — try again at the pause",
    kicked: "The host removed you from the room",
    stillLoading: "The room is still loading",
    chooseName: `Choose a name (1–${MAX_RIDER_NAME} characters)`,
    reconnectFirst: "Reconnect before joining",
    takeSeatInRound: "Take a seat between rounds — try again at the pause",
    renameSettled: RENAME_SETTLED,
    watchInRound: "Start watching between rounds — try again at the pause",
    switchAsStandIn:
      "You are standing in as host — switch sides once the host is back",
    watchersFull: `Room is full (${MAX_SPECTATORS} spectators watching)`,
    hostReplaced: "This host tab was replaced — use the newer tab",
    couldNotLoad: "Could not load the game — reload this page",
    outOfSync: "Simulation out of sync — reload this page",
    resyncing: "Simulation corrected · resyncing",
    mismatch: RULES_MISMATCH,
  },
};

/** Fuse Riders' world and frames. */
export type FuseWorld = World<
  RoomState,
  Entry,
  FuseView,
  GameEvent,
  RoomSettings
>;
export type Frame = NetFrame<FuseView>;
export type FuseSnapshot = DecodedSnapshot<RoomState, Entry>;
