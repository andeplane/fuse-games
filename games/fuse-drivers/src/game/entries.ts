import {
  ACTION,
  BOT,
  PRESENCE,
  SPECTATOR,
  isManagementEntry,
  uint32,
  type ManagementEntry,
} from "fuse-netcode";
import { CAPACITY, MAX_ROUNDS, validName } from "./basics.js";
import { type TruckInput } from "./sim/input.js";
import { OFFROAD_SHOP, type OffroadPurchase } from "./offroad/campaign.js";
import {
  isAvatar,
  parseSettings,
  validMatchId,
  playerKey,
  type FuseDriversSettings,
} from "./room.js";

/** The game's own entry kinds; 10-16 are the shared management ones. */
export const CONTROLS = 0;
export const PURCHASE = 1;

/**
 * Left, right, gas and nitro share one mask. Brake and both item bits retain their replay positions.
 * Each seat logs a change only when its held controls differ from its previous entry.
 */
export const LEFT = 1,
  RIGHT = 2,
  BRAKE = 4,
  NITRO = 8,
  ITEM = 16,
  ITEM_ALT = 32,
  GAS = 64;
export const CONTROL_BITS =
  LEFT | RIGHT | BRAKE | NITRO | ITEM | ITEM_ALT | GAS;

export const packControls = (input: TruckInput): number =>
  (input.gas ? GAS : 0) |
  (input.left ? LEFT : 0) |
  (input.right ? RIGHT : 0) |
  (input.brake ? BRAKE : 0) |
  (input.nitro ? NITRO : 0) |
  (input.item ? ITEM : 0) |
  (input.itemAlt ? ITEM_ALT : 0);

export const unpackControls = (bits: number): TruckInput => ({
  gas: (bits & GAS) !== 0,
  left: (bits & LEFT) !== 0,
  right: (bits & RIGHT) !== 0,
  brake: (bits & BRAKE) !== 0,
  nitro: (bits & NITRO) !== 0,
  item: (bits & ITEM) !== 0,
  itemAlt: (bits & ITEM_ALT) !== 0,
});

export type ControlsEntry = [
  seq: number,
  tick: number,
  kind: typeof CONTROLS,
  matchId: string,
  round: number,
  bits: number,
];
export type PurchaseEntry = [
  seq: number,
  tick: number,
  kind: typeof PURCHASE,
  matchId: string,
  round: number,
  finishTick: number,
  item: OffroadPurchase,
  cash: number,
  credits: number,
  quantity: number,
];
export type FuseDriversEntry =
  ManagementEntry<FuseDriversSettings> | ControlsEntry | PurchaseEntry;

const payloads = {
  name: validName,
  avatar: isAvatar,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  capacity: CAPACITY,
};

function bounded(value: unknown, limit: number) {
  return uint32(value) && value <= limit;
}

function validPurchase(raw: unknown[], tick: number): boolean {
  const item: unknown = raw[6];
  return (
    raw.length === 10 &&
    uint32(raw[5]) &&
    raw[5] < tick &&
    typeof item === "string" &&
    Object.hasOwn(OFFROAD_SHOP, item) &&
    bounded(raw[7], 9999) &&
    bounded(raw[8], 9) &&
    bounded(raw[9], OFFROAD_SHOP[item as OffroadPurchase].cap)
  );
}

function hasRound(
  raw: unknown,
): raw is [number, number, unknown, string, number, ...unknown[]] {
  return (
    Array.isArray(raw) &&
    uint32(raw[0]) &&
    raw[0] > 0 &&
    uint32(raw[1]) &&
    raw[1] > 0 &&
    validMatchId(raw[3]) &&
    uint32(raw[4]) &&
    raw[4] > 0 &&
    raw[4] <= MAX_ROUNDS
  );
}

function validMember(raw: ManagementEntry<unknown>) {
  if (raw[2] === ACTION) return validMatchId(raw[4]);
  const at =
    raw[2] === BOT || raw[2] === SPECTATOR ? 4 : raw[2] <= PRESENCE ? 3 : -1;
  return at < 0 || playerKey((raw as unknown[])[at]);
}

export function isFuseDriversEntry(raw: unknown): raw is FuseDriversEntry {
  if (isManagementEntry(raw, payloads)) {
    return validMember(raw);
  }
  if (!hasRound(raw)) return false;
  if (raw[2] === CONTROLS)
    return raw.length === 6 && uint32(raw[5]) && (raw[5] & ~CONTROL_BITS) === 0;
  return raw[2] === PURCHASE && validPurchase(raw, raw[1]);
}
