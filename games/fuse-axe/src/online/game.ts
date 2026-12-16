import { defaultText, type RollbackGame } from "fuse-netcode";
import { CAPACITY, RULES, STEPS_PER_TICK } from "../engine/index.js";
import {
  BOT_NAMES,
  BOT_PREFIX,
  DEFAULT_HERO,
  isHero,
  seatName,
} from "./names.js";
import {
  MAX_WATCHERS,
  parseSettings,
  createRoom,
  isEntry,
  bySlot,
  type Room,
  type Entry,
  type Settings,
} from "./room.js";
import { FIELDS, encode, decode, hash } from "./room-checkpoint.js";
import { foldTick } from "./room-tick.js";
import { view, type View } from "./room-view.js";

export const axeGame: RollbackGame<Room, Entry, View, never, Settings> = {
  id: "fuse-axe",
  rules: `${RULES}-history-1`,
  isEntry,
  createRoom,
  createTicker: () => foldTick,
  scope: (room) => ({ matchId: room.matchId, round: room.round }),
  clock: (room) => room.tick * STEPS_PER_TICK,
  steps: () => STEPS_PER_TICK,
  maxSteps: STEPS_PER_TICK,
  view,
  hash,
  checkpoint: { leading: FIELDS, encode, decode },
  members: (room) => [...room.seats.values()].sort(bySlot),
  seat: (room, id) => room.seats.get(id),
  stage: (room) => room.stage,
  settings: (room) => room.settings,
  seating: {
    capacity: CAPACITY,
    minPlayers: 1,
    maxWatchers: MAX_WATCHERS,
    seatName,
    isAvatar: isHero,
    defaultAvatar: DEFAULT_HERO,
    parseSettings,
    soloSettings: (settings) => ({ ...settings, display: false }),
    sharedScreen: (settings) => settings.display,
    botId(room, pending) {
      let number = 1;
      while (
        room.seats.has(`${BOT_PREFIX}${number}`) ||
        pending.has(`${BOT_PREFIX}${number}`)
      )
        number++;
      return `${BOT_PREFIX}${number}`;
    },
    botName: (slot) => BOT_NAMES[slot % BOT_NAMES.length]!,
    // Solo opens on the lobby's hero picker, where its host adds companions (+ BOT) before setting out.
    solo: { name: "Hero", bots: 0 },
  },
  text: {
    ...defaultText,
    solo: "Solo run",
    needTwo: "At least one hero must be seated to set out.",
    matchRunning: "A run is already under way",
    rematchLater: "REMATCH opens once the run is over",
  },
};

export {
  PLAY,
  PICK,
  CONTINUE,
  picksApply,
  MAX_WATCHERS,
  LAST_STAGE,
  CLEAR_TICKS,
  CONTINUE_TICKS,
  OUTCOMES,
  DEFAULT_SETTINGS,
  parseSettings,
  createRoom,
  isEntry,
  heroOf,
  playerOf,
  type PlayEntry,
  type PickEntry,
  type ContinueEntry,
  type Room,
  type Entry,
  type Tally,
  type Outcome,
  type Settings,
} from "./room.js";
export { foldTick, lifecycle } from "./room-tick.js";
export { encode, decode, hash } from "./room-checkpoint.js";
export { view, type SeatView, type TallyView, type View } from "./room-view.js";
