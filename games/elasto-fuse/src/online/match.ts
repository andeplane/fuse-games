import type { ManagedRoom } from "fuse-netcode";
import {
  LEVEL_COUNT,
  STEPS_PER_TICK,
  isLevel,
  type World,
} from "../engine/index.js";

const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * Elasto Fuse behind the netcode's `RollbackGame`. The room keeps the seats, the lobby's settings and one match: a
 * solo race or a bounded consecutive/random series with points for the places. Riders never touch, so each rides on
 * its own device's clock: a device logs what it holds and how far its bike has run, and the fold replays each
 * rider's steps from that, never from the room's clock. Nothing the network does can move a rider's own bike; the
 * others are seen as far as their devices have said. Between two races of a series the room rests on the finished
 * one for a few seconds.
 */
export interface Settings {
  /** One shared screen with phones as controllers. */
  display: boolean;
  /** First level for a consecutive series. */
  level: number;
  count: 1 | 3 | 5 | 10;
  order: "consecutive" | "random";
}
export const DEFAULT_SETTINGS: Settings = {
  display: false,
  level: 0,
  count: 3,
  order: "consecutive",
};
const SETTING_KEYS = ["display", "level", "count", "order"];
/** The settings boundary, for a logged entry, a command and a checkpoint alike: exactly the fields, each checked. */
export function parseSettings(raw: unknown): Settings | undefined {
  if (!plain(raw)) return;
  const keys = Object.keys(raw);
  if (
    keys.length !== SETTING_KEYS.length ||
    !SETTING_KEYS.every((key) => Object.hasOwn(raw, key))
  )
    return;
  const { display, level, count, order } = raw;
  if (
    typeof display !== "boolean" ||
    !isLevel(level) ||
    (count !== 1 && count !== 3 && count !== 5 && count !== 10) ||
    (order !== "consecutive" && order !== "random")
  )
    return;
  return { display, level: level as number, count, order };
}
/** Pure sequence derived from settings and the checkpointed match id; no mutable random state. */
export function levelsOf(settings: Settings, matchId: string): number[] {
  if (settings.order === "consecutive")
    return Array.from(
      { length: settings.count },
      (_, i) => (settings.level + i) % LEVEL_COUNT,
    );
  let seed = 2166136261;
  for (let i = 0; i < matchId.length; i++)
    seed = Math.imul(seed ^ matchId.charCodeAt(i), 16777619) >>> 0;
  if (!seed) seed = 1;
  const pool = Array.from({ length: LEVEL_COUNT }, (_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const j = (seed >>> 0) % (i + 1);
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, settings.count);
}

export const MAX_WATCHERS = 5;
/** The longest series. */
export const MAX_ROUNDS = 10;
/** Steps a tour rests on a finished race before the next one. */
export const INTERMISSION = 6 * 20 * STEPS_PER_TICK;
export type RoomStage = "lobby" | "running" | "between" | "over";

/** A rider of the current match as it started: the result names them even if the seat is gone by the end. */
export interface Entrant {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
}
/** A rider's match so far, by roster slot. */
export interface Standing {
  points: number;
  /** Races finished first. */
  wins: number;
  /** Races finished at all. */
  finishes: number;
  /** Crashes and restarts. */
  deaths: number;
  /** Race steps over the races finished, and the full limit for each one not: the tie-break, lower is better. */
  clock: number;
}
/** The finished match, frozen on the tick it was decided so every replica reports the same thing. */
export interface Decided {
  /** The game clock (`simulationTick`) as of the deciding tick: a report waits until it is confirmed. */
  clock: number;
  winner: string;
  /** The humans still seated when it ended, sorted: who can attest the result. */
  finishers: string[];
}

export interface Room extends ManagedRoom<Settings> {
  /** Highest unlocked starting level reported by each rider's current seat generation. */
  progress: Record<string, [generation: number, level: number]>;
  tick: number;
  simulationTick: number;
  matchStartTick: number;
  matchId: string;
  stage: RoomStage;
  /** The settings the current match plays with, fixed at its start. */
  play: Settings;
  /** Each rider's held bits, from the latest entry its seat logged this match; absent when nothing is held. */
  held: Record<string, number>;
  /** The match's riders in slot order; empty in the lobby. */
  roster: Entrant[];
  /** Which of the match's levels is being raced, from 0. */
  round: number;
  standings: Standing[];
  /** Between two races: steps until the next one. */
  pause: number;
  decided: Decided | null;
  world: World | null;
}

/** Roster slots from the leader down: points, then wins, then the lower clock, then the seat. */
export function order(standings: readonly Standing[]): number[] {
  return standings
    .map((_, slot) => slot)
    .sort((a, b) => {
      const sa = standings[a]!,
        sb = standings[b]!;
      return (
        sb.points - sa.points ||
        sb.wins - sa.wins ||
        sa.clock - sb.clock ||
        a - b
      );
    });
}
