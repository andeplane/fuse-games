import * as names from "./names.js";
import {
  ACTION,
  BOT,
  PRESENCE,
  SPECTATOR,
  isManagementEntry,
  uint32,
  type ManagedRoom,
  type ManagementEntry,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import {
  BOT_LEVEL_ORDER,
  INPUT_DOWN,
  INPUT_HELD,
  INPUT_LEFT,
  INPUT_RIGHT,
  LESSONS,
  MAP_IDS,
  MAX_PLAYERS,
  isMapId,
  type BotLevel,
  type GameEvent,
  type Lesson,
  type MapId,
  type Round,
  type VictoryKind,
} from "../engine/index.js";
import { MAX_WINS } from "./basics.js";

export interface Settings {
  /** How the bots that fill the free slots play. */
  botLevel: BotLevel;
  /** The map every game of the set is played on, or 0 to rotate through them. */
  map: 0 | MapId;
  /** Games a team must win to take the set, 1 to `MAX_WINS`. */
  wins: number;
  /** One shared screen, with phones as controllers. */
  display: boolean;
  /** Tutorial rooms: the bots stand still and never attack. */
  passive: boolean;
  /** Tutorial rooms: the lesson every game of the set is set up for (see the engine's `Lesson`), or "" for none. */
  lesson: "" | Lesson;
  /** Tutorial rooms: every game counts down `QUICK_COUNTDOWN_TICKS` instead of the usual 8 s or 3 s. */
  quick: boolean;
}
export const DEFAULT_SETTINGS: Settings = {
  botLevel: "medium",
  map: 0,
  wins: 2,
  display: false,
  passive: false,
  lesson: "",
  quick: false,
};
const SETTING_KEYS = [
  "botLevel",
  "display",
  "lesson",
  "map",
  "passive",
  "quick",
  "wins",
];
function hasSettingKeys(raw: unknown): raw is Record<string, unknown> {
  if (raw === null || typeof raw !== "object") return false;
  // Keys with commas make joining ambiguous.
  const keys = Object.keys(raw);
  return (
    keys.length === SETTING_KEYS.length &&
    SETTING_KEYS.every((key) => keys.includes(key))
  );
}

/** The settings a log entry carries, exactly (these seven own keys and no other); anything else is refused. */
export function parseSettings(raw: unknown): Settings | undefined {
  if (!hasSettingKeys(raw)) return;
  const { botLevel, map, wins, display, passive, lesson, quick } = raw;
  const level = BOT_LEVEL_ORDER.find((known) => known === botLevel);
  if (!level || typeof display !== "boolean") return;
  if (!uint32(wins) || wins < 1 || wins > MAX_WINS) return;
  if (map !== 0 && !isMapId(map)) return;
  if (typeof passive !== "boolean" || typeof quick !== "boolean") return;
  const known = lesson === "" ? "" : LESSONS.find((id) => id === lesson);
  if (known === undefined) return;
  return {
    botLevel: level,
    map,
    wins,
    display,
    passive,
    lesson: known,
    quick,
  };
}

export const PLAY = 0,
  PRESS = 1,
  SEAT = 2,
  ATTACK = 3;
/** A control entry starts `[seq, tick, kind, matchId, round]`: it counts only in the match and game it names. */
type Control<Kind> = [number, number, Kind, string, number];
/** `[…, PLAY, matchId, round, bits]`: a seat's held `LEFT | RIGHT | DOWN | HELD` (the engine's input bits) from this tick on. */
export type PlayEntry = [...Control<typeof PLAY>, number];
/**
 * `[…, PRESS, matchId, round, ordinal, offset]`: one press of the button, its gesture ordinal (rising along the
 * stream) and the step of the log tick (0 to `STEPS_PER_TICK - 1`) it was pressed on.
 */
export type PressEntry = [...Control<typeof PRESS>, number, number];
/**
 * `[…, ATTACK, matchId, round, ordinal, offset]`: one press of the attack button, carried the way `PRESS` is and
 * counted in the same run of gesture ordinals.
 */
export type AttackEntry = [...Control<typeof ATTACK>, number, number];
/** `[seq, tick, SEAT, slot]`: the seated member who logs it asks for that slot, outside a running game. */
export type SeatEntry = [number, number, typeof SEAT, number];
export type Entry =
  ManagementEntry<Settings> | PlayEntry | PressEntry | AttackEntry | SeatEntry;

export const STEPS_PER_TICK = 3;
export const CAPACITY = MAX_PLAYERS;
export const MAX_WATCHERS = 6;
/** Log ticks (of 50 ms) a game shows its arena before its first step; then the victory, then the pause between games. */
export const COUNTDOWN_TICKS = 60;
/** The first game of a set counts down 8 s, by design, while the card shows the three ways to win. */
export const FIRST_COUNTDOWN_TICKS = 160;
/** A room with the `quick` setting counts every game down for one second. */
export const QUICK_COUNTDOWN_TICKS = 20;
export const countdownTicks = (round: number, quick = false): number =>
  quick
    ? QUICK_COUNTDOWN_TICKS
    : round === 1
      ? FIRST_COUNTDOWN_TICKS
      : COUNTDOWN_TICKS;
/** What the engine needs of the settings to make game `round` of a set: the same on every replica and in a checkpoint. */
export const roundOptions = (
  play: Settings,
  matchId: string,
  round: number,
): {
  seed: number;
  mapId: MapId;
  botLevel: BotLevel;
  passive: boolean;
  lesson?: Lesson;
} => ({
  seed: roundSeed(matchId, round),
  mapId: mapFor(play, matchId, round),
  botLevel: play.botLevel,
  passive: play.passive,
  ...(play.lesson === "" ? {} : { lesson: play.lesson }),
});
export const OUTRO_TICKS = 60;
export const BETWEEN_TICKS = 100;
/** What a `PLAY` entry may hold; the press edges travel as `PRESS` and `ATTACK`. */
export const HELD_BITS = INPUT_LEFT | INPUT_RIGHT | INPUT_DOWN | INPUT_HELD;

/** One decided game of the set, frozen at the tick it was decided on. */
export interface GameRecord {
  round: number;
  mapId: MapId;
  /** The winning team and how it won. */
  team: number;
  kind: VictoryKind;
  /** Engine steps the game took. */
  steps: number;
  /** The log tick it was recorded on: a report waits until that tick is confirmed. */
  tick: number;
  /** Who sat in each slot, "" where a bot played. */
  crew: string[];
  /** The seated members who were connected, sorted. */
  present: string[];
}
/** One member's play over the set. */
export interface Stats {
  games: number;
  gameWins: number;
  kills: number;
  deaths: number;
  berries: number;
}
export const noStats = (): Stats => ({
  games: 0,
  gameWins: 0,
  kills: 0,
  deaths: 0,
  berries: 0,
});

export interface Room extends ManagedRoom<Settings> {
  tick: number;
  matchId: string;
  /** The game of the set being played, from 1; 0 in the lobby. */
  round: number;
  stage: Stage;
  /** The settings the current set plays with, fixed at its start. */
  play: Settings;
  /** Games won this set, per team. */
  score: number[];
  results: GameRecord[];
  /** The team that took the set once `stage` is "over", else -1. */
  winner: number;
  /** The log tick the game's first step runs on: its countdown ends there. */
  startAt: number;
  /** The log tick the decided game's victory screen ends on; 0 while it is undecided. */
  endAt: number;
  /** The log tick the next game starts on, while `between`. */
  resumeAt: number;
  /** Each playing member's held bits, from the latest entry it logged this game. */
  held: Record<string, number>;
  /** Seat swaps asked for and not yet answered: member id to the occupied slot it wants. */
  asks: Record<string, number>;
  /** Everyone who sat through the end of a game this set: the name and slot they last had. */
  roster: Record<string, { name: string; slot: number }>;
  stats: Record<string, Stats>;
  world: Round | null;
  /** What the latest log tick's steps did, in order. Output, not state: neither hashed nor checkpointed. */
  events: GameEvent[];
}

const payloads = {
  name: names.validName,
  avatar: names.isAvatar,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  capacity: CAPACITY,
};

const positive = (v: unknown): v is number => uint32(v) && v > 0;

function validGesture(ordinal: number, offset: unknown) {
  return ordinal > 0 && uint32(offset) && offset < STEPS_PER_TICK;
}

function isControl(raw: unknown[]): boolean {
  const [seq, tick, kind, matchId, round, value, offset] = raw;
  if (!positive(seq) || !positive(tick)) return false;
  if (kind === SEAT)
    return raw.length === 4 && uint32(matchId) && matchId < CAPACITY;
  if (!names.validMatchId(matchId) || !uint32(round) || !uint32(value))
    return false;
  if (kind === PLAY) return raw.length === 6 && value <= HELD_BITS;
  return (
    (kind === PRESS || kind === ATTACK) &&
    raw.length === 7 &&
    validGesture(value, offset)
  );
}
export function isEntry(raw: unknown): raw is Entry {
  if (isManagementEntry(raw, payloads)) {
    // No bot holds a seat here: the engine plays every slot without a person.
    if (raw[2] === BOT) return false;
    if (raw[2] === ACTION) return names.validMatchId(raw[4]);
    const at = raw[2] === SPECTATOR ? 4 : raw[2] <= PRESENCE ? 3 : -1;
    return at < 0 || names.playerKey((raw as unknown[])[at]);
  }
  return Array.isArray(raw) && isControl(raw);
}

/** The member seated in each slot, "" where nobody sits; with `connected`, only those here to play. */
function crewOf(seats: Iterable<SeatRecord>, connected: boolean): string[] {
  const crew = Array.from({ length: CAPACITY }, () => "");
  for (const seat of seats)
    if (!seat.watcher && (!connected || seat.connected))
      crew[seat.slot] = seat.id;
  return crew;
}
/** Who sits in each slot, present or not. */
export const seated = (room: Pick<Room, "seats">): string[] =>
  crewOf(room.seats.values(), false);
/** Who plays each slot right now: the connected seats. Every other slot is the bot's. */
export const pilots = (room: Pick<Room, "seats">): string[] =>
  crewOf(room.seats.values(), true);

/** A game's seed: FNV-1a over its match id and number. */
export function roundSeed(matchId: string, round: number): number {
  let h = 0x811c9dc5;
  for (const c of `${matchId}:${round}`)
    h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return h >>> 0;
}
/** The map game `round` of the set is played on: the chosen one, or a rotation that starts where the match id says. */
export const mapFor = (play: Settings, matchId: string, round: number): MapId =>
  play.map || MAP_IDS[(roundSeed(matchId, 0) + round - 1) % MAP_IDS.length]!;
