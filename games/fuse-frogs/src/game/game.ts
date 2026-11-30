import { defaultText, type RollbackGame, type Stage } from "fuse-netcode";
import { decodeRoom, encodeRoom, hashRoom } from "./checkpoint.js";
import { TICK_MS, freshRun } from "./board.js";
import type { Run } from "./model.js";
import {
  BOT_PREFIX,
  CAPACITY,
  MAX_WATCHERS,
  createRoom,
  foldTick,
  isAvatar,
  isFuseFrogsEntry,
  parseSettings,
  players,
  ranking,
  seatName,
  type FuseFrogsEntry,
  type FuseFrogsEvent,
  type FuseFrogsRoom,
  type FuseFrogsSettings,
} from "./rules.js";
import { TUNING } from "./tuning.js";

/** The rules id: peers on different rules refuse each other. Bump it with any change to the fold or `TUNING`. */
export const RULES = "fuse-frogs-1";

export type FuseFrogsPlayerView = Run & {
  id: string;
  name: string;
  slot: number;
  avatarId: string;
  bot: boolean;
  connected: boolean;
  /** Whether this seat has a run this match (false in the lobby and for a seat taken after the start). */
  playing: boolean;
  /** 1-based place among this match's runs by swarms, then earlier last clear, then slot; 0 without a run. */
  rank: number;
};

/** What the Fuse Frogs UI renders. Outcomes are read from here, not from events, so a rollback's correction shows. */
export interface FuseFrogsView {
  /** The game clock: the log tick. */
  tick: number;
  phase: Stage;
  matchId: string;
  /** The board sequence's seed: `boardAt(seed, run.board)` is the board a run is on. */
  seed: number;
  /** Game ms the first board takes taps from. */
  startMs: number;
  /** Game ms at this frame: `tick × TICK_MS`. */
  nowMs: number;
  /** A room's 3-2-1 is running: the match is on, the boards are not yet. */
  countdown: boolean;
  /** Seated players in slot order. A seat without a run shows the first board on a full clock. */
  players: FuseFrogsPlayerView[];
  watchers: { id: string; name: string; connected: boolean }[];
  winnerId?: string;
  /** One shared screen with phones as controllers. */
  display: boolean;
}

export function fuseFrogsView(room: FuseFrogsRoom): FuseFrogsView {
  const nowMs = room.tick * TICK_MS,
    order = ranking(room);
  return {
    tick: room.tick,
    phase: room.stage,
    matchId: room.matchId,
    seed: room.seed,
    startMs: room.startMs,
    nowMs,
    countdown: room.stage === "running" && nowMs < room.startMs,
    players: players(room).map((seat) => {
      const run = room.runs[seat.id];
      return {
        ...(run ??
          freshRun(
            room.seed,
            (room.stage === "lobby" ? 0 : room.startMs) + TUNING.startMs,
          )),
        id: seat.id,
        name: seat.name,
        slot: seat.slot,
        avatarId: seat.avatarId,
        bot: seat.bot,
        connected: seat.connected,
        playing: run !== undefined,
        rank: run ? order.indexOf(seat.id) + 1 : 0,
      };
    }),
    watchers: [...room.seats.values()]
      .filter((seat) => seat.watcher)
      .map((seat) => ({
        id: seat.id,
        name: seat.name,
        connected: seat.connected,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    ...(room.winner ? { winnerId: room.winner } : {}),
    display: room.settings.display,
  };
}

export const fuseFrogsGame: RollbackGame<
  FuseFrogsRoom,
  FuseFrogsEntry,
  FuseFrogsView,
  FuseFrogsEvent,
  FuseFrogsSettings
> = {
  id: "fuse-frogs",
  rules: RULES,
  tickMs: TICK_MS,
  isEntry: isFuseFrogsEntry,
  createRoom,
  createTicker: () => foldTick,
  scope: (room) => ({ matchId: room.matchId, round: 1 }),
  clock: (room) => room.tick,
  steps: () => 1,
  maxSteps: 1,
  view: fuseFrogsView,
  hash: hashRoom,
  checkpoint: { leading: 5, encode: encodeRoom, decode: decodeRoom },
  // Slot then id: an order that depends only on the room, so a device that recovered it from a checkpoint (which
  // lists seats by slot) names members exactly as the devices that folded it.
  members: (room) =>
    [...room.seats.values()].sort(
      (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    ),
  seat: (room, id) => room.seats.get(id),
  stage: (room) => room.stage,
  settings: (room) => room.settings,
  seating: {
    capacity: CAPACITY,
    // One rider may race alone in a room as well as solo.
    minPlayers: 1,
    maxWatchers: MAX_WATCHERS,
    seatName,
    isAvatar,
    defaultAvatar: "robot",
    parseSettings,
    soloSettings: (settings) => ({ ...settings, display: false }),
    sharedScreen: (settings) => settings.display,
    botId(room, pending) {
      // Never an id this match remembers, so a new bot does not inherit a departed one's run.
      let number = 1;
      const taken = (id: string) =>
        room.seats.has(id) || pending.has(id) || Object.hasOwn(room.roster, id);
      while (taken(`${BOT_PREFIX}${number}`)) number++;
      return `${BOT_PREFIX}${number}`;
    },
    botName: (slot) => `Bot ${slot + 1}`,
    solo: { name: "You", bots: 0 },
  },
  text: defaultText,
};
