import {
  memberId,
  uint32,
  type ManagedRoom,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import { validName } from "./basics.js";
import { type FinishedRace } from "./result.js";
import { type RaceState } from "./sim/race.js";
import type { Track } from "./sim/track.js";
import {
  getOffroadCourse,
  isOffroadCourse,
  OFFROAD_COURSE_NAMES,
} from "./offroad/course.js";
import { type OffroadDriver } from "./offroad/campaign.js";

export * from "./basics.js";

export const trackNames = (): readonly string[] => OFFROAD_COURSE_NAMES;
export const trackFor = (name: string): Track =>
  getOffroadCourse(isOffroadCourse(name) ? name : DEFAULT_SETTINGS.track).track;

export type FuseDriversEvent =
  | { type: "pickup"; id: string }
  | { type: "lap"; id: string; lap: number }
  | { type: "finish"; id: string; place: number };

export interface FuseDriversSettings {
  /** Which committed map the next race runs on. */
  track: string;
  /** One screen with phones as controllers. */
  display: boolean;
  /** Races in a series. Zero keeps the original repeating campaign. */
  races: number;
  mode: "classic" | "battle";
}

export const MAX_SERIES_RACES = 8;
export const isSeriesLength = (value: unknown): value is number =>
  uint32(value) && value <= MAX_SERIES_RACES;
export const DEFAULT_SETTINGS: FuseDriversSettings = {
  track: "offroad-4", // Sidewinder opens the DOS campaign.
  display: false,
  races: 3,
  mode: "classic",
};

export interface FuseDriversRoom extends ManagedRoom<FuseDriversSettings> {
  recentFinishes: FinishedRace[];
  /** -1 in the lobby. Each subsequent race follows the original schedule from the selected opener. */
  campaignIndex: number;
  /** Ordinal within the active series; independent of DOS course order and the receipt's round. */
  seriesRace: number;
  /** Locked at the first start; later setting changes configure the next series. Zero in the lobby. */
  seriesLength: number;
  /** Immutable snapshots keyed by the grid's member IDs. A reclaimed slot cannot inherit its wallet. */
  garage: Record<string, OffroadDriver>;
  /** Roster at the finish, retained even when a driver leaves or renames afterwards. */
  finishSeats: FinishSeat[];
  /** Log tick that decided the result; later lobby management cannot delay its confirmation. */
  finishTick: number;
  /** The log tick, which is the netcode's clock; the race keeps its own simulation tick. */
  tick: number;
  matchId: string;
  round: number;
  stage: Stage;
  /** The seeded race, or undefined in the lobby before the first start. */
  race?: RaceState;
  /** Which seat drives which truck slot, by slot index. */
  grid: string[];
  /** The controls each seat last logged, so a seat that logs nothing keeps driving as it was. */
  controls: Record<string, number>;
}

export interface FinishSeat {
  id: string;
  name: string;
  slot: number;
  connected: boolean;
}

export const isAvatar = (value: unknown): value is string =>
  ["robot", "fox", "cat", "alien", "ghost"].includes(value as string);

/** A member id safe to use as a record key: never an inherited Object property name. */
export const playerKey = (value: unknown): value is string =>
  memberId(value) && !(value in Object.prototype);

export const validMatchId = (value: unknown): value is string =>
  typeof value === "string" && /^[\x21-\x7e]{1,64}$/.test(value);

export function seatName(raw: string): string | undefined {
  const name = Array.from(raw.replace(/\p{Cs}/gu, "").trim())
    .slice(0, 18)
    .join("")
    .trim();
  return validName(name) ? name : undefined;
}

const SUPPORTED_SETTINGS = new Set(["track", "display", "races", "mode"]);
function settingsKeys(keys: string[]) {
  return (
    keys.includes("track") &&
    keys.includes("display") &&
    keys.every((key) => SUPPORTED_SETTINGS.has(key))
  );
}

export function parseSettings(raw: unknown): FuseDriversSettings | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return;
  const keys = Object.keys(raw);
  const { track, display, races, mode } = raw as Partial<FuseDriversSettings>;
  if (!settingsKeys(keys)) return;
  if (typeof display !== "boolean") return;
  if (typeof track !== "string" || !isOffroadCourse(track)) return;
  const length = keys.includes("races") ? races : DEFAULT_SETTINGS.races;
  const raceMode = keys.includes("mode") ? mode : DEFAULT_SETTINGS.mode;
  if (raceMode !== "classic" && raceMode !== "battle") return;
  return isSeriesLength(length)
    ? { track, display, races: length, mode: raceMode }
    : undefined;
}

export const seriesComplete = (room: FuseDriversRoom): boolean =>
  room.stage === "over" &&
  room.seriesLength > 0 &&
  room.seriesRace >= room.seriesLength;

/** Seats in an order derived from the room alone, never from map insertion or packet arrival. */
export function players(room: FuseDriversRoom): SeatRecord[] {
  return [...room.seats.values()]
    .filter((seat) => !seat.watcher)
    .sort(
      (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

export function createRoom(
  matchId: string,
  settings: FuseDriversSettings,
): FuseDriversRoom {
  return {
    tick: 0,
    matchId,
    round: 1,
    stage: "lobby",
    recentFinishes: [],
    campaignIndex: -1,
    seriesRace: 0,
    seriesLength: 0,
    garage: {},
    seats: new Map(),
    settings: { ...DEFAULT_SETTINGS, ...settings },
    grid: [],
    controls: {},
    finishSeats: [],
    finishTick: 0,
  };
}

/** The VGA game advances once per three retraces, approximately 70/3 updates per second. */
export const stepsForTick = (tick: number): number => (tick % 6 === 0 ? 2 : 1);
