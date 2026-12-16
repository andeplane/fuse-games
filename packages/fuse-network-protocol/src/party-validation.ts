import { isBoolean, isString } from "./fields.js";
import {
  validPartyConfig,
  partyPhase,
  type PartyMember,
  type PartySnapshot,
  type PartyStanding,
} from "./party.js";

export const PARTY_CAPACITY = 5;
const playerCounts = [2, 3, 4, PARTY_CAPACITY];
const phases = Object.values(partyPhase);

export const validPartyId = (id: unknown): id is string =>
  isString(id) && /^[a-f0-9]{24}$/.test(id);

/** A change in the roster can make the host's original playlist incompatible.
 * Keep that selection visible for editing until the Cup starts. */
export function validPartySetup({
  phase,
  config,
  players,
}: Pick<PartySnapshot, "phase" | "config" | "players">) {
  if (
    !phases.includes(phase) ||
    !Array.isArray(players) ||
    !players.length ||
    players.length > PARTY_CAPACITY
  )
    return false;
  if (phase === partyPhase.lobby)
    return playerCounts.some((count) => validPartyConfig(config, count));
  return validPartyConfig(config, players.length);
}

/** A roster must be a one-to-one mapping between member IDs and seat numbers. */
export function partyMemberIds(
  players: readonly PartyMember[],
  validName: (name: string) => boolean,
): Set<string> | undefined {
  const ids = new Set<string>();
  const slots = new Set<number>();
  for (const player of players) {
    if (
      !validMember(player) ||
      !validName(player.name) ||
      ids.has(player.id) ||
      slots.has(player.slot)
    )
      return;
    ids.add(player.id);
    slots.add(player.slot);
  }
  return ids;
}

function validMember(player: PartyMember): boolean {
  return (
    !!player &&
    validPartyId(player.id) &&
    Number.isInteger(player.slot) &&
    player.slot >= 0 &&
    player.slot < PARTY_CAPACITY &&
    isBoolean(player.online) &&
    isBoolean(player.ready)
  );
}

export function validPartyStandings(
  rows: PartyStanding[],
  players: ReadonlySet<string>,
): boolean {
  if (!Array.isArray(rows) || rows.length !== players.size) return false;
  const ids = new Set<string>();
  for (const row of rows) {
    if (
      !row ||
      !players.has(row.id) ||
      ids.has(row.id) ||
      !validStanding(row, players.size)
    )
      return false;
    ids.add(row.id);
  }
  return true;
}

function validStanding(row: PartyStanding, count: number) {
  return (
    Number.isSafeInteger(row.place) &&
    row.place >= 1 &&
    row.place <= count &&
    Number.isSafeInteger(row.points) &&
    row.points >= 0
  );
}
