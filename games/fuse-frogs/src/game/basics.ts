/**
 * Fuse Frogs' constants and id rules, with the shared name policy. The room service's registration (`../platform.ts`)
 * reads them without loading the netcode.
 */

export {
  validPlayerName as validName,
  MAX_PLAYER_NAME as MAX_NAME,
} from "fuse-platform/player-name";

/** Seats per room: 1–5 players, bots included. */
export const CAPACITY = 5;
/** The most boards one run can clear; far past anything a run within the clock's cap reaches. */
export const MAX_SWARMS = 100_000;
/** The most taps one run can log. */
export const MAX_TAPS = 10_000_000;

export const BOT_PREFIX = "bot:";
export const isBotId = (id: string): boolean => /^bot:[0-9]{1,6}$/.test(id);
