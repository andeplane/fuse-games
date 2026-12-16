import {
  hasLogPosition,
  isManagementEntry,
  uint32,
  type ManagedRoom,
  type ManagementEntry,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import {
  CAPACITY,
  OUTER_MS,
  isInput,
  parseSettings,
  type Settings,
  type World,
  type WorldView,
} from "../engine/index.js";
import { isAvatar, playerKey, validMatchId, validName } from "./names.js";

export type { Settings } from "../engine/index.js";

export const PLAY = 0;
export const LOADOUT = 1;
export const BEGIN_LOADOUT = 2;
export const MAX_WATCHERS = 5;
export const LOG_TICK_MS = OUTER_MS;
export type Loadout = [number, number, number, number, number];
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: typeof PLAY,
  matchId: string,
  round: number,
  bits: number,
];
export type LoadoutEntry = [
  seq: number,
  tick: number,
  kind: typeof LOADOUT,
  matchId: string,
  round: 0 | 1,
  weapons: Loadout,
];
export type BeginLoadoutEntry = [
  seq: number,
  tick: number,
  kind: typeof BEGIN_LOADOUT,
  matchId: string,
  round: 1,
];
export type Entry =
  ManagementEntry<Settings> | PlayEntry | LoadoutEntry | BeginLoadoutEntry;

/** Each Fuse input tick runs one native 10ms outer frame; the world owns its internal physics clocks. */
export interface Room extends ManagedRoom<Settings> {
  tick: number;
  simulationTick: number;
  matchId: string;
  round: number;
  stage: Stage;
  play: Settings;
  held: Record<string, number>;
  /** Brief controls wait for the next native 11ms physics pulse, including after recovery. */
  pendingPressed: Record<string, number>;
  loadouts: Record<string, Loadout>;
  winner: string;
  world: World | null;
}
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
export interface View {
  tick: number;
  logTick: number;
  stage: Stage;
  matchId: string;
  round: number;
  settings: Settings;
  play: Settings;
  seats: SeatView[];
  loadouts: Record<string, Loadout>;
  winner: string;
  world: WorldView | null;
}
const payloads = {
  name: validName,
  avatar: isAvatar,
  settings: (raw: unknown) => parseSettings(raw) !== undefined,
  memberKey: playerKey,
  matchKey: validMatchId,
  capacity: CAPACITY,
};
const shapeLoadout = (raw: unknown): raw is Loadout =>
  Array.isArray(raw) &&
  raw.length === 5 &&
  raw.every((id) => uint32(id) && id < 38);
export function isEntry(raw: unknown): raw is Entry {
  if (isManagementEntry(raw, payloads)) return true;
  return (
    hasLogPosition(raw) &&
    (raw.length === 5 || raw.length === 6) &&
    validMatchId(raw[3]) &&
    (raw[2] === PLAY
      ? raw.length === 6 && uint32(raw[4]) && isInput(raw[5])
      : raw[2] === LOADOUT
        ? raw.length === 6 &&
          (raw[4] === 0 || raw[4] === 1) &&
          shapeLoadout(raw[5])
        : raw[2] === BEGIN_LOADOUT && raw.length === 5 && raw[4] === 1)
  );
}
export function createRoom(matchId: string, settings: Settings): Room {
  return {
    tick: 0,
    simulationTick: 0,
    matchId,
    round: 0,
    stage: "lobby",
    seats: new Map(),
    settings: { ...settings },
    play: { ...settings },
    held: {},
    pendingPressed: {},
    loadouts: {},
    winner: "",
    world: null,
  };
}
export const riders = (room: Room): SeatRecord[] =>
  [...room.seats.values()]
    .filter((seat) => !seat.watcher)
    .sort((a, b) => a.slot - b.slot);
