import { validPlayerName as validName } from "fuse-platform/player-name";
import {
  hasLogPosition,
  isManagementEntry,
  memberId,
  uint32,
  type ManagementEntry,
} from "fuse-netcode";
import {
  DIFFICULTIES,
  HERO_KINDS,
  ITEMS,
  ITEM_SLOTS,
  MAP_MAX,
  MARKS,
  MAX_ID,
  MAX_SEATS,
  STEER_MAX,
  isInt,
  type Command,
  type Difficulty,
  type HeroKind,
} from "../engine/index.js";
import { MAP_IDS } from "./maps.js";

export interface Settings {
  /** Riders per team: 1v1, 2v2 or 3v3. A start grows it to fit the highest seated slot. */
  size: number;
  /** The difficulty of the bot that plays each slot (0–5) while nobody does. */
  bots: Difficulty[];
  /** One shared screen, with phones as controllers. */
  display: boolean;
  /**
   * The hero picked for each slot (0–5), or null to take the first free one (`pickHeroes`). A hero is picked once a
   * team (slots of one parity); the other team may pick it too.
   */
  heroes: (HeroKind | null)[];
  /**
   * The map (`maps.ts`), or null for the size's default. A match fixes it at its start: `play.map` names the map the
   * match plays, the default when the chosen one has too few forts for the size it starts at.
   */
  map: string | null;
}
export const DEFAULT_SETTINGS: Settings = {
  size: 1,
  bots: Array<Difficulty>(MAX_SEATS).fill("normal"),
  display: false,
  heroes: Array<HeroKind | null>(MAX_SEATS).fill(null),
  map: null,
};
const SETTING_KEYS = ["bots", "display", "heroes", "map", "size"];

function parseHeroes(heroes: unknown): Settings["heroes"] | undefined {
  if (!Array.isArray(heroes) || heroes.length !== MAX_SEATS) return;
  const picks = heroes.map((h) =>
    h === null ? null : HERO_KINDS.find((k) => k === h),
  );
  const repeated = picks.some(
    (h, slot) =>
      h && picks.findIndex((o, s) => o === h && s % 2 === slot % 2) !== slot,
  );
  if (picks.includes(undefined) || repeated) return;
  return picks as Settings["heroes"];
}

/** Exactly these five own keys, in range; anything else is refused. */
export function parseSettings(raw: unknown): Settings | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return;
  const keys = Object.keys(raw).sort();
  if (keys.join() !== SETTING_KEYS.join()) return;
  const { size, bots, display, heroes, map } = raw as Record<string, unknown>;
  if (map !== null && !MAP_IDS.includes(map as string)) return;
  if (!uint32(size) || size < 1 || size > MAX_SEATS / 2) return;
  if (typeof display !== "boolean" || !Array.isArray(bots)) return;
  if (bots.length !== MAX_SEATS) return;
  const picks = parseHeroes(heroes);
  if (!picks) return;
  const levels = bots.map((b) => DIFFICULTIES.find((d) => d === b));
  if (levels.every((d) => d !== undefined))
    return {
      size,
      bots: levels,
      display,
      heroes: picks,
      map: map as string | null,
    };
}

/**
 * Control kinds. A control entry is `[seq, tick, kind, matchId, ...args]` and counts only in the match it names; its
 * seat is the slot its author sits in, never a field. Kinds 0 and 1 (a factory's order and the army's stance) went
 * with v3's waves and are refused at the boundary. Args: MOVE `x, y` (a tile); STEER `dx, dy` (the stick); CAST `slot, x, y` or `slot, x, y, markIndex, id` (a unit spell's
 * chosen target); ATTACK `markIndex, id` (`MARKS`: a unit's id, a hero's seat or a building's site id); ATTACK_MOVE
 * `x, y` (a tile). MOVE, ATTACK, ATTACK_MOVE and CAST take one more arg, `1`, to queue the order behind the hero's
 * current one (shift-click, `orders.ts`) instead of replacing it. BUY `itemId` (`ITEMS`), SELL `slot` and USE_ITEM
 * `slot, x, y` (a tile, for a BLINK) work the shop (`shop.ts`). Whether the target exists and is an enemy, and whether
 * the hero may buy, sell or use, is the engine's to check on the step.
 */
export const MOVE = 2,
  STEER = 3,
  CAST = 4,
  ATTACK = 5,
  ATTACK_MOVE = 6,
  BUY = 7,
  SELL = 8,
  USE_ITEM = 9;
/** The highest control kind. */
export const LAST = USE_ITEM;
export type ControlEntry = [number, number, number, string, ...number[]];
export type Entry = ManagementEntry<Settings> | ControlEntry;

export const CAPACITY = MAX_SEATS;
export const MAX_WATCHERS = 6;
/** Log ticks (of 50 ms) between the start and the first step. */
export const COUNTDOWN_TICKS = 60;
export const AVATAR = "brick";
export const BOT_PREFIX = "bot:";
export const BOT_NAMES = "Rivet Sprocket Tread Bolt Gasket Piston".split(" ");

// ---- names and ids ----
export const validMatchId = (value: unknown): value is string =>
  typeof value === "string" && /^[\x21-\x7e]{1,64}$/.test(value);
/** A member id safe as a record key: never one of `Object.prototype`'s names. */
export const playerKey = (value: unknown): value is string =>
  memberId(value) && !(value in Object.prototype);
export const isAvatar = (value: unknown): value is string => value === AVATAR;

// ---- entries ----
const int = isInt;
/** A target: its `MARKS` index and an id in range. */
const mark = ([of, id]: unknown[]) =>
  int(of, 0, MARKS.length - 1) && int(id, 0, MAX_ID);
/** A tile, then the queued flag when present. */
const tile = ([x, y, ...queued]: unknown[]) =>
  int(x, 0, MAP_MAX - 1) && int(y, 0, MAP_MAX - 1) && flag(queued);
/** The optional trailing queued flag: absent, or exactly 1. */
const flag = (rest: unknown[]) =>
  rest.length === 0 || (rest.length === 1 && rest[0] === 1);
const ARGS: Readonly<Record<number, (args: unknown[]) => boolean>> = {
  [MOVE]: tile,
  [STEER]: ([x, y]) =>
    int(x, -STEER_MAX, STEER_MAX) && int(y, -STEER_MAX, STEER_MAX),
  [CAST]: ([s, x, y, ...rest]) =>
    int(s, 0, 3) &&
    int(x, 0, MAP_MAX - 1) &&
    int(y, 0, MAP_MAX - 1) &&
    (rest.length < 2 ? flag(rest) : mark(rest) && flag(rest.slice(2))),
  [ATTACK]: (args) => mark(args) && flag(args.slice(2)),
  [ATTACK_MOVE]: tile,
  [BUY]: ([id]) => int(id, 0, ITEMS.length - 1),
  [SELL]: ([slot]) => int(slot, 0, ITEM_SLOTS - 1),
  [USE_ITEM]: ([slot, x, y]) =>
    int(slot, 0, ITEM_SLOTS - 1) &&
    int(x, 0, MAP_MAX - 1) &&
    int(y, 0, MAP_MAX - 1),
};
/** The argument counts each control kind takes. */
const ARITY: Readonly<Record<number, readonly number[]>> = {
  [MOVE]: [2, 3],
  [STEER]: [2],
  [CAST]: [3, 4, 5, 6],
  [ATTACK]: [2, 3],
  [ATTACK_MOVE]: [2, 3],
  [BUY]: [1],
  [SELL]: [1],
  [USE_ITEM]: [3],
};
const payloads = {
  name: validName,
  avatar: isAvatar,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  memberKey: playerKey,
  matchKey: validMatchId,
  capacity: CAPACITY,
};
/** The wire boundary: management entries by the shared rules, controls by shape and integer range. */
export function isEntry(raw: unknown): raw is Entry {
  if (isManagementEntry(raw, payloads)) return true;
  if (!hasLogPosition(raw)) return false;
  const [, , kind, matchId, ...args] = raw;
  return (
    int(kind, MOVE, LAST) &&
    validMatchId(matchId) &&
    ARITY[kind]!.includes(args.length) &&
    ARGS[kind]!(args)
  );
}

/** The engine command an accepted control entry asks of `seat`. */
export function command(entry: ControlEntry, seat: number): Command {
  const [, , kind, , a = 0, b = 0, c = 0, d, e, f] = entry;
  if (kind === STEER) return { seat, type: "steer", dx: a, dy: b };
  if (kind === BUY) return { seat, type: "buy", item: a };
  if (kind === SELL) return { seat, type: "sell", slot: a };
  if (kind === USE_ITEM) return { seat, type: "useItem", slot: a, x: b, y: c };
  // The queued flag is the last arg of a queued entry: the third of a MOVE, ATTACK or ATTACK_MOVE, a CAST's fourth or
  // sixth.
  const queued =
    kind === CAST
      ? entry.length === 8 || entry.length === 10
      : entry.length === 7;
  const q = queued ? { queued } : {};
  if (kind === MOVE) return { seat, type: "move", x: a, y: b, ...q };
  if (kind === ATTACK) return { seat, type: "attack", of: a, id: b, ...q };
  if (kind === ATTACK_MOVE)
    return { seat, type: "attackMove", x: a, y: b, ...q };
  if (d !== undefined && e !== undefined && entry.length >= 9)
    return { seat, type: "cast", slot: a, x: b, y: c, of: d, id: e, ...q };
  return { seat, type: "cast", slot: a, x: b, y: c, ...q };
}
