import {
  hasLogPosition,
  isManagementEntry,
  uint32,
  type ManagedRoom,
  type ManagementEntry,
  type SeatRecord,
} from "fuse-netcode";
import {
  CAPACITY,
  TEAM_MAX,
  MAP_IDS,
  isInput,
  isMapId,
  isTeamMapId,
  isSeed,
  RANDOM,
  type MapId,
  type Rider,
  type Slot,
  type World,
  TEAM_MAP_IDS,
} from "../engine/index.js";
import { validName } from "../basics.js";
import { isAvatar, playerKey, validMatchId } from "./names.js";

/**
 * Fuseball behind the netcode's `RollbackGame`. The room keeps the seats, the lobby's settings and one match: its
 * world, who rides in it and, once it is won, who was there to see it. One log tick folds the management entries,
 * each rider's held controls and the bots' answers, then runs the tick's micro-steps (six, or fewer in slow motion).
 * A match is one world from 0–0 to its third point: points and countdowns are the engine's, so there are no rounds.
 */
export interface Settings {
  /** One shared screen with phones as controllers. */
  display: boolean;
  /** The arena the next match is played in. */
  mapId: MapId;
  /** The random arena's uint32 seed; zero for handmade arenas. */
  seed: number;
  /**
   * Riders a side: 1 is a duel, on a duel arena or the random one; 2 and 3 are 2v2 and 3v3, on a team arena. A
   * start grows it to seat everybody in the room, up to three a side.
   */
  size: number;
}
export const DEFAULT_SETTINGS: Settings = {
  display: false,
  mapId: MAP_IDS[0],
  seed: 0,
  size: 1,
};
/** The settings for a mode: the arena kept when it suits the mode, otherwise the mode's first. */
export function settingsFor(settings: Settings, size: number): Settings {
  const team = size > 1;
  if (team === isTeamMapId(settings.mapId)) return { ...settings, size };
  return {
    ...settings,
    size,
    mapId: team ? TEAM_MAP_IDS[0] : MAP_IDS[0],
    seed: 0,
  };
}
function settingsFields(raw: Record<string, unknown>) {
  return (
    Object.keys(raw).length === 4 &&
    ["display", "mapId", "seed", "size"].every((key) => Object.hasOwn(raw, key))
  );
}
const teamSize = (value: unknown): value is number =>
  uint32(value) && value >= 1 && value <= TEAM_MAX;
/** The settings boundary, for logged entries, commands and checkpoints: exactly four checked fields. */
export function parseSettings(raw: unknown): Settings | undefined {
  if (!plain(raw) || !settingsFields(raw)) return;
  const { display, mapId, seed, size } = raw;
  if (
    typeof display !== "boolean" ||
    !isMapId(mapId) ||
    !isSeed(seed) ||
    (mapId !== RANDOM && seed !== 0) ||
    !teamSize(size) ||
    // A team arena is for teams, and nothing else is.
    size > 1 !== isTeamMapId(mapId)
  )
    return;
  return { display, mapId, seed, size };
}

export const PLAY = 0;
/** A seat's held control bits from this tick on, for the match it names. A point reset keeps what is held. */
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: typeof PLAY,
  matchId: string,
  bits: number,
];
export const SIDE = 1;
/** In the lobby, a seat asks to change sides: it moves to the lowest free seat of the other side, if there is one. */
export type SideEntry = [
  seq: number,
  tick: number,
  kind: typeof SIDE,
  matchId: string,
];
export type Entry = ManagementEntry<Settings> | PlayEntry | SideEntry;

export const MAX_WATCHERS = 5;
/** A room is in its lobby, in a match, or looking at a finished one; a match has no break between rounds. */
export type RoomStage = "lobby" | "running" | "over";

/**
 * A bot's controls for the tick about to run: ordinary held bits, read off the world like a player reads the screen.
 * It is asked once per log tick, so a bot presses and releases no faster than a device can.
 */
export type BotInput = (world: World, rider: Rider) => number;
/** A bot that holds nothing. */
export const idleBot: BotInput = () => 0;
/** A rider of the current match as it started: the result names them even if the seat is gone by the end. */
export interface Entrant {
  id: string;
  name: string;
  /** The side they ride for. Entrants are in the riders' order, so the sides take turns down the roster. */
  slot: Slot;
  bot: boolean;
}
/** The finished match, frozen on the tick it was decided so every replica reports the same thing. */
export interface Decided {
  /** The game clock (`simulationTick`) as of the deciding tick: a report waits until it is confirmed. */
  clock: number;
  winner: string;
  /** The side that won. `winner` is that side's first rider, which is what a result names. */
  side: Slot;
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
  /** The match's riders in the world's order; empty in the lobby. */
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
  if (!hasLogPosition(raw)) return false;
  if (raw.length === 4 && raw[2] === SIDE && validMatchId(raw[3])) return true;
  return (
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
