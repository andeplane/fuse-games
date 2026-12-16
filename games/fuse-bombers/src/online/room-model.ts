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
  BOT_DIFFICULTIES,
  DOWN,
  LEFT,
  MAX_PLAYERS,
  RIGHT,
  UP,
  type BotDifficulty,
  type RoundResult,
  type RoundState,
} from "../engine/index.js";
import type { PlayerResult } from "fuse-platform";
import type { HistoryReceipt } from "fuse-ui/results-history";
import * as names from "./names.js";

/**
 * Fuse Bombers behind the netcode's `RollbackGame`, shaped like Fuse Choppers. The room keeps the seats, the match
 * (crowns and round results) and the current round; one log tick of 50 ms folds the management entries and each
 * seat's controls, then runs `STEPS_PER_TICK` 60 Hz engine steps (the engine plays the bot seats itself).
 */
export interface Settings {
  /** Round wins that take the match, 1 to `MAX_WINS`. */
  wins: number;
  /** How the room's bots play. */
  difficulty: BotDifficulty;
  /** One shared screen, with phones as controllers. */
  display: boolean;
}
export const MAX_WINS = 9;
export const DEFAULT_SETTINGS: Settings = {
  wins: 3,
  difficulty: "normal",
  display: false,
};
const SETTING_KEYS = ["difficulty", "display", "wins"];
/** The settings a log entry carries, exactly (these three own keys and no other); anything else is refused. */
export function parseSettings(raw: unknown): Settings | undefined {
  if (raw === null || typeof raw !== "object") return;
  // Key by key: a joined string cannot tell two keys from one that holds a comma.
  const keys = Object.keys(raw);
  if (keys.length !== SETTING_KEYS.length) return;
  if (!SETTING_KEYS.every((key) => keys.includes(key))) return;
  const { wins, difficulty, display } = raw as Record<string, unknown>;
  const level = BOT_DIFFICULTIES.find((d) => d === difficulty);
  if (uint32(wins) && wins >= 1 && wins <= MAX_WINS && level)
    if (typeof display === "boolean")
      return { wins, difficulty: level, display };
}

export const PLAY = 0,
  PRESS = 1;
/** A control entry starts `[seq, tick, kind, matchId, round]`: it counts only in the match and round it names. */
type Control<Kind> = [number, number, Kind, string, number];
/** `[…, PLAY, matchId, round, bits]`: a seat's held `UP | DOWN | LEFT | RIGHT` from this tick on. */
export type PlayEntry = [...Control<typeof PLAY>, number];
/**
 * `[…, PRESS, matchId, round, ordinal, offset]`: one fire press, its gesture ordinal (rising along the stream)
 * and the step of the log tick (0 to `STEPS_PER_TICK - 1`) it was pressed on.
 */
export type PressEntry = [...Control<typeof PRESS>, number, number];
export type Entry = ManagementEntry<Settings> | PlayEntry | PressEntry;

export const STEPS_PER_TICK = 3;
export const CAPACITY = MAX_PLAYERS;
export const MAX_WATCHERS = 5;
/** Log ticks (of 50 ms) a round shows its gunships before its first step; then the aftermath, then the scoreboard. */
export const COUNTDOWN_TICKS = 60;
export const OUTRO_TICKS = 40;
export const BETWEEN_TICKS = 100;
export const DIRECTIONS = UP | DOWN | LEFT | RIGHT;

export interface RoundRecord {
  round: number;
  tick: number;
  players: PlayerResult[];
  finishers: string[];
  /** The round's winner, or "" for a draw. */
  winner: string;
  reason: RoundResult["reason"];
}
export interface Room extends ManagedRoom<Settings> {
  tick: number;
  matchId: string;
  round: number;
  stage: Stage;
  /** The settings the current match plays with, fixed at its start. */
  play: Settings;
  /** Crowns this match, by member id. */
  wins: Record<string, number>;
  results: RoundRecord[];
  pastMatches: HistoryReceipt[][];
  /** The match winner once `stage` is "over" ("" when nobody won a round). */
  winner: string;
  /** The log tick the round's first step runs on: its countdown ends there. */
  startAt: number;
  /** The log tick the decided round's aftermath ends on; 0 while it is undecided. */
  endAt: number;
  /** The log tick the next round starts on, while `between`. */
  resumeAt: number;
  /** Who flies each gunship of the round: member ids by castle index. */
  ships: string[];
  roster: { id: string; name: string; slot: number; bot: boolean }[];
  /** Each seat's held direction bits, from the latest entry it logged this round. */
  held: Record<string, number>;
  world: RoundState | null;
}

export type MatchFormat = "match" | "cup";
/** The most rounds a match plays: past it the leader wins. */
export const maxRounds = (
  settings: Settings,
  format: MatchFormat = "match",
): number => (format === "cup" ? 1 : settings.wins * CAPACITY + 3);

const payloads = {
  name: names.validName,
  avatar: names.isAvatar,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  memberKey: names.playerKey,
  matchKey: names.validMatchId,
  capacity: CAPACITY,
};
export function isEntry(raw: unknown): raw is Entry {
  if (isManagementEntry(raw, payloads)) return true;
  if (!hasLogPosition(raw)) return false;
  const [, , kind, matchId, round, value, offset] = raw;
  const positive = (v: unknown): v is number => uint32(v) && v > 0;
  const scoped = names.validMatchId(matchId) && uint32(round) && uint32(value);
  if (kind === PLAY) return scoped && raw.length === 6 && value <= DIRECTIONS;
  return (
    kind === PRESS &&
    scoped &&
    raw.length === 7 &&
    positive(value) &&
    uint32(offset) &&
    offset < STEPS_PER_TICK
  );
}

export function createRoom(matchId: string, settings: Settings): Room {
  // Only what `parseSettings` takes: a stray or out-of-range field would make every checkpoint of the room refused.
  const { wins, difficulty, display } = settings,
    valid = parseSettings({ wins, difficulty, display }) ?? DEFAULT_SETTINGS;
  return {
    tick: 0,
    matchId,
    round: 0,
    stage: "lobby",
    seats: new Map(),
    settings: { ...valid },
    play: { ...valid },
    wins: {},
    results: [],
    pastMatches: [],
    winner: "",
    startAt: 0,
    endAt: 0,
    resumeAt: 0,
    ships: [],
    roster: [],
    held: {},
    world: null,
  };
}

/** Whether a seat flies a new round: it is here, stepped away, or a bot (an offline rider is skipped). */
export const entrant = (seat: SeatRecord): boolean =>
  !seat.watcher && (seat.connected || seat.away || seat.bot);
/** A round's seed: FNV-1a over its match id and number. */
export function roundSeed(matchId: string, round: number): number {
  let h = 0x811c9dc5;
  for (const c of `${matchId}:${round}`)
    h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return h >>> 0;
}

/** The match winner once its latest round decides it ("" when nobody won a round); undefined while it plays on. */
export function verdict(
  {
    wins,
    results,
    round,
    play,
  }: Pick<Room, "wins" | "results" | "round" | "play">,
  format: MatchFormat,
): string | undefined {
  const winner = results.at(-1)?.winner ?? "";
  const crowned = winner !== "" && wins[winner]! >= play.wins;
  if (!crowned && round < maxRounds(play, format)) return;
  // Past the round limit: most crowns, then the latest round won (two crowned members never share one), then the id,
  // so the leader never depends on the order the crowns were recorded in.
  const last = (id: string) => results.map((r) => r.winner).lastIndexOf(id);
  const leader = Object.keys(wins).sort(
    (a, b) =>
      wins[b]! - wins[a]! || last(b) - last(a) || (a < b ? -1 : a > b ? 1 : 0),
  )[0];
  return crowned ? winner : (leader ?? "");
}

/** A bounded array without holes, as required for incoming room and history records. */
export const list = (raw: unknown, max: number): raw is unknown[] =>
  Array.isArray(raw) &&
  raw.length <= max &&
  Object.keys(raw).length === raw.length;
