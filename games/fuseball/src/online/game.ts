import { orderedSeats, defaultText, type RollbackGame } from "fuse-netcode";
import {
  CAPACITY,
  RULES,
  botInput,
  toView,
  type Slot,
  type WorldView,
} from "../engine/index.js";
import { GAME_ID } from "../basics.js";
import { AVATAR, BOT_NAMES, isAvatar, seatName } from "./names.js";
import {
  type Room,
  type Settings,
  parseSettings,
  MAX_WATCHERS,
  type RoomStage,
  type Entrant,
  type Entry,
  type BotInput,
  isEntry,
  createRoom,
} from "./room.js";
import { freeBotId } from "./seating.js";
import { steps, MAX_STEPS_PER_TICK, foldTick } from "./room-tick.js";
import { encode, decode, hash } from "./room-checkpoint.js";

export interface SeatView {
  id: string;
  name: string;
  avatarId: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  away: boolean;
  watcher: boolean;
}
/** What the screen renders. Outcomes are read from here, never from events, so a rollback's correction shows. */
export interface View {
  /** The game clock: micro-steps simulated, six per log tick, fewer in slow motion. */
  tick: number;
  logTick: number;
  stage: RoomStage;
  matchId: string;
  /** The lobby's settings: the next match's map. */
  settings: Settings;
  /** The settings of the match being played. */
  play: Settings;
  seats: SeatView[];
  /** The match's riders in slot order, named as they started. */
  roster: Entrant[];
  /** The winning side's first rider once `stage` is "over", otherwise "". */
  winner: string;
  /** The side that won once `stage` is "over", otherwise −1. */
  winnerSide: -1 | Slot;
  world: WorldView | null;
}

export function view(room: Room): View {
  return {
    tick: room.simulationTick,
    logTick: room.tick,
    stage: room.stage,
    matchId: room.matchId,
    settings: { ...room.settings },
    play: { ...room.play },
    seats: orderedSeats(room.seats.values()).map((seat) => ({
      id: seat.id,
      name: seat.name,
      avatarId: seat.avatarId,
      slot: seat.slot,
      bot: seat.bot,
      connected: seat.connected,
      away: seat.away === true,
      watcher: seat.watcher === true,
    })),
    roster: room.roster.map((entrant) => ({ ...entrant })),
    winner: room.decided?.winner ?? "",
    winnerSide: room.decided?.side ?? -1,
    world: room.world ? toView(room.world) : null,
  };
}

export type FuseballGame = RollbackGame<Room, Entry, View, never, Settings>;

/**
 * The game with `bot` answering for bot seats. Every device in a room must fold with the same bot, which is why the
 * default is the engine's own (covered by `RULES`); a test passes a typed fake.
 */
export function createFuseballGame(bot: BotInput = botInput): FuseballGame {
  return {
    id: GAME_ID,
    rules: RULES,
    isEntry,
    createRoom,
    createTicker: () => (room, creatorId, streams) =>
      foldTick(room, creatorId, streams, bot),
    // One match is one scope: a point reset inside it is the engine's, not a new round.
    scope: (room) => ({ matchId: room.matchId, round: 0 }),
    clock: (room) => room.simulationTick,
    steps,
    maxSteps: MAX_STEPS_PER_TICK,
    view,
    hash,
    checkpoint: { leading: 5, encode, decode },
    // Slot then id: an order that depends only on the room, so a device that recovered it from a checkpoint names
    // members exactly as the devices that folded it.
    members: (room) => orderedSeats(room.seats.values()),
    seat: (room, id) => room.seats.get(id),
    stage: (room) => room.stage,
    settings: (room) => room.settings,
    matchSettings: (room) => room.play,
    seating: {
      capacity: CAPACITY,
      capacityFor: (room) => 2 * room.settings.size,
      maxWatchers: MAX_WATCHERS,
      seatName,
      isAvatar,
      defaultAvatar: AVATAR,
      parseSettings,
      soloSettings: (settings) => ({ ...settings, display: false }),
      sharedScreen: (settings) => settings.display,
      // A start seats a bot wherever nobody is, so one rider is enough.
      minPlayers: 1,
      botId: freeBotId,
      botName: (slot) => BOT_NAMES[slot % BOT_NAMES.length]!,
      solo: { name: "You", bots: 1 },
    },
    text: {
      ...defaultText,
      needTwo: "Take a seat to start: the empty places are filled with bots.",
    },
  };
}

export const fuseballGame: FuseballGame = createFuseballGame();

export * from "./room.js";
export { lifecycle } from "./seating.js";
export {
  firstStepBits,
  foldTick,
  steps,
  MAX_STEPS_PER_TICK,
} from "./room-tick.js";
export { encode, decode, hash } from "./room-checkpoint.js";
