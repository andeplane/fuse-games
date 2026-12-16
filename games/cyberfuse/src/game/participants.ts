import { uint32, type SeatRecord } from "fuse-netcode";
import {
  CAPACITY,
  MAX_WATCHERS,
  isBotId,
  validName,
  plain,
  validBits,
} from "./basics.js";
import {
  armory,
  validLoadout,
  playerKey,
  type CyberfuseRoom,
  type Operative,
} from "./rules.js";

function decodeOperative(raw: unknown): Operative | undefined {
  if (!plain(raw)) return;
  const { id, name, slot, bot } = raw;
  if (
    !playerKey(id) ||
    !validName(name) ||
    !uint32(slot) ||
    slot >= CAPACITY ||
    typeof bot !== "boolean" ||
    bot !== isBotId(id)
  )
    return;
  return { id, name, slot, bot };
}
function validConnection({
  watcher,
  away,
  connected,
  bot,
  generation,
}: {
  watcher: unknown;
  away: unknown;
  connected: boolean;
  bot: boolean;
  generation: unknown;
}) {
  return !(
    (watcher !== undefined && watcher !== true) ||
    (away !== undefined && away !== true) ||
    (away && (connected || bot)) ||
    (bot && (!connected || watcher || generation !== undefined)) ||
    (!bot && !uint32(generation))
  );
}

function validSlot(
  slot: unknown,
  avatarId: unknown,
  watcher: unknown,
): slot is number {
  return watcher
    ? slot === -1 && avatarId === ""
    : uint32(slot) && slot < CAPACITY && avatarId === "robot";
}

function decodeSeat(raw: unknown): SeatRecord | undefined {
  if (
    !plain(raw) ||
    Object.keys(raw).some(
      (k) =>
        ![
          "id",
          "name",
          "slot",
          "avatarId",
          "connected",
          "bot",
          "watcher",
          "generation",
          "away",
        ].includes(k),
    )
  )
    return;
  const {
    id,
    name,
    slot,
    avatarId,
    connected,
    bot,
    watcher,
    generation,
    away,
  } = raw;
  if (
    !playerKey(id) ||
    !validName(name) ||
    typeof connected !== "boolean" ||
    typeof bot !== "boolean" ||
    bot !== isBotId(id) ||
    !validConnection({ watcher, away, connected, bot, generation }) ||
    !validSlot(slot, avatarId, watcher)
  )
    return;
  return {
    id,
    name,
    slot,
    avatarId: watcher ? "" : "robot",
    connected,
    bot,
    ...(watcher ? { watcher: true } : {}),
    ...(away ? { away: true } : {}),
    ...(uint32(generation) ? { generation } : {}),
  };
}

export function decodeSeats(rawSeats: unknown) {
  if (!Array.isArray(rawSeats) || rawSeats.length > CAPACITY + MAX_WATCHERS)
    return;
  const seats = new Map<string, SeatRecord>();
  const slots = new Set<number>();
  let watchers = 0;
  for (const value of rawSeats) {
    const seat = decodeSeat(value);
    if (!seat || seats.has(seat.id)) return;
    if (seat.watcher) {
      if (++watchers > MAX_WATCHERS) return;
    } else {
      if (slots.has(seat.slot)) return;
      slots.add(seat.slot);
    }
    seats.set(seat.id, seat);
  }
  return seats;
}

export function decodeRoster(rawRoster: unknown) {
  if (!Array.isArray(rawRoster) || rawRoster.length > CAPACITY) return;
  const roster: Operative[] = [];
  for (const value of rawRoster) {
    const entry = decodeOperative(value);
    if (
      !entry ||
      Object.keys(value).length !== 4 ||
      roster.some((p) => p.id === entry.id || p.slot === entry.slot)
    )
      return;
    roster.push(entry);
  }

  return roster;
}

export type RoomHeader = Pick<
  CyberfuseRoom,
  | "stage"
  | "mode"
  | "campaign"
  | "round"
  | "firstRound"
  | "matchId"
  | "settings"
>;
type Participants = Pick<CyberfuseRoom, "seats" | "roster">;

function playerSeat(seat: SeatRecord | undefined) {
  return seat && !seat.bot && !seat.watcher;
}

export function decodeLoadouts(
  rawLoadouts: unknown,
  armoryKey: string,
  room: RoomHeader,
  { seats, roster }: Participants,
) {
  if (!plain(rawLoadouts) || Object.keys(rawLoadouts).length > CAPACITY) return;
  const { stage } = room;
  const loadouts: CyberfuseRoom["loadouts"] = {};
  const shop = armory(room);
  if (armoryKey !== "" && armoryKey !== shop?.key) return;
  for (const [id, kit] of Object.entries(rawLoadouts)) {
    const seat = seats.get(id);
    if (
      !playerSeat(seat) ||
      !armoryKey ||
      !shop ||
      !validLoadout(kit) ||
      !kit.length ||
      !kit.every((w) => shop.spec.allowedWeapons.includes(w)) ||
      (stage === "between" && !roster.some((p) => p.id === id))
    )
      return;
    loadouts[id] = [...kit];
  }
  return loadouts;
}

export function decodeHeld(rawHeld: unknown, { seats, roster }: Participants) {
  if (!plain(rawHeld)) return;
  const held: CyberfuseRoom["held"] = {};
  if (Object.keys(rawHeld).length > CAPACITY) return;
  for (const [id, raw] of Object.entries(rawHeld)) {
    const seat = seats.get(id);
    if (
      !roster.some((p) => p.id === id && !p.bot) ||
      !seat?.connected ||
      !plain(raw) ||
      Object.keys(raw).length !== 2 ||
      !validBits(raw.bits) ||
      !uint32(raw.generation) ||
      raw.generation !== seat.generation
    )
      return;
    held[id] = { bits: raw.bits, generation: raw.generation };
  }
  return held;
}
