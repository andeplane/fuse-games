import {
  hasLogPosition,
  isManagementEntry,
  type LifecycleHooks,
  type ManagedRoom,
  type ManagementEntry,
  type SeatRecord,
} from "fuse-netcode";
import {
  CAPACITY,
  DEFAULT_RULES,
  MIN_RIDERS,
  createWorld,
  isBotLevel,
  isHits,
  isInput,
  isPace,
  isSeconds,
  isTarget,
  seedOf,
  type BotLevel,
  type Pace,
  type Rules,
  type World,
} from "../engine/index.js";
import { validName } from "../basics.js";
import { AVATAR, isAvatar, playerKey, validMatchId } from "./names.js";

/**
 * Fuse Surge behind the netcode's `RollbackGame`. The room keeps the seats, the lobby's settings and one match: its
 * world, who rides in it and, once it is won, who was there to see it. One log tick folds the management entries,
 * each rider's held controls and the bots' answers, then runs the tick's six steps. A match is one world from its
 * first countdown to its last round: rounds are the engine's, so the room sees one continuous scope.
 */
export interface Settings {
  /** One shared screen with phones as controllers. */
  display: boolean;
  /** Hits that put a rider in the pit. */
  hits: number;
  /** A round's clock, seconds; riders still standing when it runs out draw the round. 0 is endless. */
  seconds: number;
  /** How fast surges come and speed up: 0 chill, 1 standard, 2 frantic. */
  pace: Pace;
  /** Round wins that take the match. */
  target: number;
  /** Five clean dodges in a row win a foothold back. */
  recover: boolean;
  /** The switchable rules: a jump in the air, tall surges, the Warden's lane bolts, a glide while jump is held. */
  double: boolean;
  tall: boolean;
  boss: boolean;
  glide: boolean;
  /** How well bots play: 0 easy, 1 normal, 2 hard. */
  bot: BotLevel;
}
/** The rules that are plain switches, in the order the menus show them. */
export const SWITCHES = ["double", "tall", "boss", "glide"] as const;
export type Switch = (typeof SWITCHES)[number];
export const DEFAULT_SETTINGS: Settings = {
  display: false,
  ...DEFAULT_RULES,
  bot: 1,
};
const SETTING_KEYS = [
  "display",
  "hits",
  "seconds",
  "pace",
  "target",
  "recover",
  ...SWITCHES,
  "bot",
];
/** What the engine plays by, out of the room's settings. */
export const rulesOf = (settings: Settings): Rules => ({
  hits: settings.hits,
  seconds: settings.seconds,
  pace: settings.pace,
  target: settings.target,
  recover: settings.recover,
  double: settings.double,
  tall: settings.tall,
  boss: settings.boss,
  glide: settings.glide,
});
/** The settings boundary, for a logged entry, a command and a checkpoint alike: exactly these fields, each checked. */
export function parseSettings(raw: unknown): Settings | undefined {
  if (!plain(raw)) return;
  const keys = Object.keys(raw);
  if (
    keys.length !== SETTING_KEYS.length ||
    !SETTING_KEYS.every((key) => Object.hasOwn(raw, key))
  )
    return;
  const { display, hits, seconds, pace, target, recover, bot } = raw;
  const { double, tall, boss, glide } = raw;
  if (
    typeof display !== "boolean" ||
    typeof recover !== "boolean" ||
    typeof double !== "boolean" ||
    typeof tall !== "boolean" ||
    typeof boss !== "boolean" ||
    typeof glide !== "boolean" ||
    !isHits(hits) ||
    !isSeconds(seconds) ||
    !isPace(pace) ||
    !isTarget(target) ||
    !isBotLevel(bot)
  )
    return;
  return {
    display,
    hits,
    seconds,
    pace,
    target,
    recover,
    double,
    tall,
    boss,
    glide,
    bot,
  };
}

export const PLAY = 0;
/** A seat's held control bits from this tick on, for the match it names. A new round keeps what is held. */
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: typeof PLAY,
  matchId: string,
  bits: number,
];
export type Entry = ManagementEntry<Settings> | PlayEntry;

export const MAX_WATCHERS = 5;
/** A room is in its lobby, in a match, or looking at a finished one; rounds are inside the match. */
export type RoomStage = "lobby" | "running" | "over";

/**
 * A bot's controls for the tick about to run: ordinary held bits, read off the world like a player reads the screen.
 * It is asked once per log tick, so a bot presses and releases no faster than a device can.
 */
export type BotInput = (world: World, slot: number, level: BotLevel) => number;
/** A bot that holds nothing. */
export const idleBot: BotInput = () => 0;
/** A rider of the current match as it started: the result names them even if the seat is gone by the end. */
export interface Entrant {
  id: string;
  name: string;
  /** Its lane on the deck. */
  slot: number;
  bot: boolean;
}
/** The finished match, frozen on the tick it was decided so every replica reports the same thing. */
export interface Decided {
  /** The game clock (`simulationTick`) as of the deciding tick: a report waits until it is confirmed. */
  clock: number;
  /** Whoever has the most round wins, in slot order: one rider, or several when the match is drawn. */
  winners: string[];
  /** The humans still seated when it ended, sorted: who can attest the result. */
  finishers: string[];
}

export interface Room extends ManagedRoom<Settings> {
  tick: number;
  simulationTick: number;
  matchId: string;
  stage: RoomStage;
  /** The settings the current match plays with, fixed at its start. */
  play: Settings;
  /** Each rider's held bits, from the latest entry its seat logged this match; absent when nothing is held. */
  held: Record<string, number>;
  /** The match's riders in lane order (two to five); empty in the lobby. */
  roster: Entrant[];
  decided: Decided | null;
  world: World | null;
}

const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const payloads = {
  name: validName,
  avatar: isAvatar,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  memberKey: playerKey,
  matchKey: validMatchId,
  capacity: CAPACITY,
};
export function isEntry(raw: unknown): raw is Entry {
  if (isManagementEntry(raw, payloads)) return true;
  return (
    hasLogPosition(raw) &&
    raw.length === 5 &&
    raw[2] === PLAY &&
    validMatchId(raw[3]) &&
    isInput(raw[4])
  );
}

export function createRoom(matchId: string, settings: Settings): Room {
  return {
    tick: 0,
    simulationTick: 0,
    matchId,
    stage: "lobby",
    seats: new Map(),
    settings: { ...settings },
    play: { ...settings },
    held: {},
    roster: [],
    decided: null,
    world: null,
  };
}

/** Seats in slot order, watchers excluded. */
export const riders = (room: Room): SeatRecord[] =>
  [...room.seats.values()]
    .filter((seat) => !seat.watcher)
    .sort((a, b) => a.slot - b.slot);

function resetMatch(room: Room, matchId: string): void {
  room.matchId = matchId;
  room.play = { ...room.settings };
  room.stage = "lobby";
  room.held = {};
  room.roster = [];
  room.decided = null;
  room.world = null;
}
/** Starts a match for the seats, in seat order, or leaves the room in its lobby when fewer than two are seated. */
function beginMatch(room: Room): void {
  const seated = riders(room);
  if (seated.length < MIN_RIDERS) return;
  room.stage = "running";
  room.roster = seated.map((seat, index) => ({
    id: seat.id,
    name: seat.name,
    slot: index,
    bot: seat.bot,
  }));
  room.world = createWorld(
    seated.map((seat) => seat.id),
    rulesOf(room.play),
    seedOf(room.matchId),
  );
}

export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: AVATAR,
  start(room, matchId) {
    if (riders(room).length < MIN_RIDERS) return;
    resetMatch(room, matchId);
    beginMatch(room);
  },
  // A rematch with too few riders left falls back to the lobby, where the room can seat someone or add a bot.
  rematch(room, matchId) {
    resetMatch(room, matchId);
    beginMatch(room);
  },
  lobby(room, matchId) {
    resetMatch(room, matchId);
  },
};
