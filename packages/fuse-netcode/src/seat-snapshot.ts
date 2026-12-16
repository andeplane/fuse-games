import type { SeatRecord } from "./management.js";
import { uint32 } from "./wire.js";

interface SeatDecoderOptions {
  capacity: number;
  playerKey: (value: unknown) => value is string;
  validName: (value: unknown) => value is string;
  validAvatar: (value: unknown, bot: boolean) => value is string;
}

const SEAT_KEYS = [
  "id",
  "name",
  "slot",
  "avatarId",
  "connected",
  "bot",
  "watcher",
  "generation",
  "away",
];

interface SeatPlacement {
  slot: unknown;
  avatarId: unknown;
  generation: unknown;
  bot: boolean;
  watcher: boolean;
}

function validSeatPlacement(
  { slot, avatarId, generation, bot, watcher }: SeatPlacement,
  {
    capacity,
    validAvatar,
  }: Pick<SeatDecoderOptions, "capacity" | "validAvatar">,
): boolean {
  if (watcher)
    return !bot && slot === -1 && avatarId === "" && uint32(generation);
  return (
    uint32(slot) &&
    slot < capacity &&
    validAvatar(avatarId, bot) &&
    (bot ? generation === undefined : uint32(generation))
  );
}

const optionalTrue = (value: unknown) => value === undefined || value === true;

function seatFields(raw: unknown): raw is Record<string, unknown> {
  return (
    raw !== null &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    !Object.keys(raw).some((key) => !SEAT_KEYS.includes(key))
  );
}

/** Decode one object seat from a checkpoint, leaving game-specific values to the caller. */
export function createSeatDecoder({
  capacity,
  playerKey,
  validName,
  validAvatar,
}: SeatDecoderOptions): (raw: unknown) => SeatRecord | undefined {
  const placement = { capacity, validAvatar };
  return function decodeSeat(raw) {
    if (!seatFields(raw)) return;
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
      !optionalTrue(watcher) ||
      !optionalTrue(away) ||
      (away === true && connected) ||
      !validSeatPlacement(
        { slot, avatarId, generation, bot, watcher: watcher === true },
        placement,
      )
    )
      return;
    return {
      id,
      name,
      slot: slot as number,
      avatarId: avatarId as string,
      connected,
      bot,
      ...(watcher ? { watcher: true } : {}),
      ...(generation !== undefined ? { generation: generation as number } : {}),
      ...(away ? { away: true } : {}),
    };
  };
}

type SeatListDecoderOptions = (
  | SeatDecoderOptions
  | { capacity: number; decodeSeat: (raw: unknown) => SeatRecord | undefined }
) & { maxWatchers: number };

function seatMap(
  items: unknown[],
  decodeSeat: (item: unknown) => SeatRecord | undefined,
  maxWatchers: number,
) {
  const seats = new Map<string, SeatRecord>();
  const occupied = new Set<number>();
  let watchers = 0;
  for (const item of items) {
    const seat = decodeSeat(item);
    if (!seat || seats.has(seat.id)) return;
    if (seat.watcher) {
      if (++watchers > maxWatchers) return;
    } else {
      if (occupied.has(seat.slot)) return;
      occupied.add(seat.slot);
    }
    seats.set(seat.id, seat);
  }
  return seats;
}

/** Decode the full seat list, keeping checkpoint order and enforcing unique players and occupied slots. */
export function createSeatListDecoder(
  options: SeatListDecoderOptions,
): (raw: unknown) => Map<string, SeatRecord> | undefined {
  const { capacity, maxWatchers } = options;
  const decodeSeat =
    "decodeSeat" in options ? options.decodeSeat : createSeatDecoder(options);
  return function decodeSeats(raw) {
    if (!Array.isArray(raw) || raw.length > capacity + maxWatchers) return;
    return seatMap(raw, decodeSeat, maxWatchers);
  };
}

/** Canonical seat order for views and checkpoint encoders. Watchers can share a slot. */
export const compareSeats = (a: SeatRecord, b: SeatRecord): number =>
  a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function orderedSeats(seats: Iterable<SeatRecord>): SeatRecord[] {
  return [...seats].sort(compareSeats);
}
