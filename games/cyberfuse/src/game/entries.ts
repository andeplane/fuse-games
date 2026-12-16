import {
  ACTION,
  BOT,
  JOIN,
  PRESENCE,
  SPECTATOR,
  isManagementEntry,
  memberId,
  uint32,
  type ManagementEntry,
} from "fuse-netcode";
import {
  CAPACITY,
  isBotId,
  validBits,
  validName,
  parseSettings,
  type CyberfuseSettings,
} from "./basics.js";
export const PLAY = 0,
  ADVANCE = 1,
  EQUIP = 2;
export const validMatchId = (raw: unknown): raw is string =>
  typeof raw === "string" && /^[\x21-\x7e]{1,64}$/.test(raw);
export const playerKey = (raw: unknown): raw is string =>
  memberId(raw) && !(raw in Object.prototype);
export const isAvatar = (raw: unknown): raw is string => raw === "robot";
export type CyberfuseEntry =
  | ManagementEntry<CyberfuseSettings>
  | [number, number, typeof PLAY, string, number, number]
  | [number, number, typeof ADVANCE, string, number]
  | [number, number, typeof EQUIP, string, number, string, number[]];

export const validLoadout = (v: unknown): v is number[] =>
  Array.isArray(v) &&
  v.length <= 3 &&
  new Set(v).size === v.length &&
  v.every((id) => uint32(id) && id < 16);

function validManagementPlayer(raw: ManagementEntry<unknown>): boolean {
  if (raw[2] === ACTION) return validMatchId(raw[4]);
  const id =
    raw[2] === BOT || raw[2] === SPECTATOR
      ? raw[4]
      : raw[2] <= PRESENCE
        ? raw[3]
        : undefined;
  if (id !== undefined && !playerKey(id)) return false;
  if (raw[2] === BOT) return typeof id === "string" && isBotId(id);
  if (raw[2] === JOIN || raw[2] === SPECTATOR)
    return typeof id === "string" && !isBotId(id);
  return true;
}

function validEquipmentAction(raw: readonly unknown[]) {
  return (
    raw.length === 7 &&
    typeof raw[5] === "string" &&
    /^(campaign|dogfight)\/\d{1,2}\/\d{1,2}$/.test(raw[5]) &&
    validLoadout(raw[6])
  );
}

function validAction(raw: unknown): boolean {
  if (
    !Array.isArray(raw) ||
    !uint32(raw[0]) ||
    !raw[0] ||
    !uint32(raw[1]) ||
    !raw[1] ||
    !validMatchId(raw[3]) ||
    !uint32(raw[4])
  )
    return false;
  if (raw[2] === EQUIP) return validEquipmentAction(raw);
  return (
    raw[4] > 0 &&
    ((raw[2] === PLAY && raw.length === 6 && validBits(raw[5])) ||
      (raw[2] === ADVANCE && raw.length === 5))
  );
}

export function isCyberfuseEntry(raw: unknown): raw is CyberfuseEntry {
  return isManagementEntry(raw, {
    name: validName,
    avatar: isAvatar,
    settings: (v) => !!parseSettings(v),
    capacity: CAPACITY,
  })
    ? validManagementPlayer(raw)
    : validAction(raw);
}
