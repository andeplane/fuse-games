import { uint32, hasLogPosition, isManagementEntry } from "fuse-netcode";
import {
  CAPACITY,
  MAX_SONG_MS,
  MIN_SONG_MS,
  MODES,
  TICK_MS,
  isCode,
  type Library,
} from "../engine/index.js";
import { validName } from "../basics.js";
import { isAvatar, playerKey, validMatchId } from "./names.js";
import type { Settings, Entry } from "./game.js";
import { SESSION_LENGTHS } from "./session.js";

/** The most charts one song offers a room. */
export const MAX_CHARTS = 16;
const SETTING_KEYS = ["display", "song", "mode", "chart", "songs", "random"];

export const PLAY = 0,
  PICK = 1,
  READY = 2,
  LOBBY_READY = 3;
/**
 * The longest a started song waits for its devices to have the audio, in log ticks (30 s): a device that never
 * answers, a tab left in the background, does not keep the room from its song.
 */
export const HOLD_TICKS = Math.round(30000 / TICK_MS);
export const MAX_WATCHERS = 5;

export const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
export const chartIndex = (value: unknown): value is number =>
  Number.isInteger(value) &&
  (value as number) >= 0 &&
  (value as number) < MAX_CHARTS;

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
/** A match's seed, from its id. */
export function seedOf(matchId: string): number {
  let seed = FNV_OFFSET_BASIS;
  for (let i = 0; i < matchId.length; i++)
    seed = Math.imul(seed ^ matchId.charCodeAt(i), FNV_PRIME) >>> 0;
  return seed;
}

function playEntry(raw: readonly unknown[]) {
  return (
    raw.length === 6 &&
    uint32(raw[3]) &&
    isCode(raw[4]) &&
    typeof raw[5] === "number" &&
    Number.isInteger(raw[5]) &&
    raw[5] >= MIN_SONG_MS &&
    raw[5] <= MAX_SONG_MS
  );
}
function lobbyVote(raw: readonly unknown[]) {
  return (
    raw.length === 6 &&
    uint32(raw[3]) &&
    uint32(raw[4]) &&
    raw[4] < CAPACITY &&
    typeof raw[5] === "boolean"
  );
}

export function entryValidation(library: Library) {
  /** The settings boundary, for a logged entry, a command and a checkpoint alike: exactly the fields, each checked. */
  function parseSettings(raw: unknown): Settings | undefined {
    if (!plain(raw)) return;
    const keys = Object.keys(raw);
    if (
      keys.length !== SETTING_KEYS.length ||
      !SETTING_KEYS.every((key) => Object.hasOwn(raw, key))
    )
      return;
    const { display, song, mode, chart, songs, random } = raw;
    if (
      typeof display !== "boolean" ||
      typeof song !== "string" ||
      !library.song(song) ||
      !Number.isInteger(mode) ||
      (mode as number) < 0 ||
      (mode as number) >= MODES ||
      !chartIndex(chart) ||
      !SESSION_LENGTHS.includes(songs as number) ||
      typeof random !== "boolean"
    )
      return;
    return {
      display,
      song,
      mode: mode as number,
      chart,
      songs: songs as number,
      random,
    };
  }

  const payloads = {
    name: validName,
    avatar: isAvatar,
    settings: (value: unknown) => parseSettings(value) !== undefined,
    memberKey: playerKey,
    matchKey: validMatchId,
    capacity: CAPACITY,
  };
  function isEntry(raw: unknown): raw is Entry {
    if (isManagementEntry(raw, payloads)) return true;
    if (!hasLogPosition(raw)) return false;
    if (raw[2] === PLAY) return playEntry(raw);
    if (raw[2] === READY) return raw.length === 4 && uint32(raw[3]);
    if (raw[2] === LOBBY_READY) return lobbyVote(raw);
    return raw[2] === PICK && raw.length === 4 && chartIndex(raw[3]);
  }
  return { parseSettings, isEntry };
}
