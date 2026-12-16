import { memberId, uint32, type SeatRecord } from "fuse-netcode";
import { plain, integer } from "../engine/codec.js";
import type { Arena } from "../engine/arena.js";
import { isHistoryBot } from "./activity.js";

export const CAPACITY = 5;
export const name = (v: unknown): v is string =>
  typeof v === "string" &&
  v.trim() === v &&
  v.length > 0 &&
  v.length <= 24 &&
  !/[\x00-\x1f\x7f]/.test(v);

export const avatar = (v: unknown): v is string => v === "keeper";

const SEAT_FIELDS = new Set([
  "id",
  "name",
  "slot",
  "avatarId",
  "connected",
  "bot",
  "generation",
  "away",
]);

function validSeatPresence(s: Record<string, unknown>, id: string) {
  // Bot seats are always connected and have no stream generation or away field.
  if (s.bot)
    return (
      isHistoryBot(id) &&
      s.connected === true &&
      !Object.hasOwn(s, "generation") &&
      !Object.hasOwn(s, "away")
    );
  // Human seats require a generation and can only be away while absent.
  return (
    !isHistoryBot(id) &&
    uint32(s.generation) &&
    (s.away === undefined || s.away === true) &&
    !(s.away && s.connected)
  );
}
function parseSeat(
  s: unknown,
  seats: ReadonlyMap<string, SeatRecord>,
): SeatRecord | undefined {
  if (
    !plain(s) ||
    Object.keys(s).some((k) => !SEAT_FIELDS.has(k)) ||
    !memberId(s.id) ||
    !name(s.name) ||
    !integer(s.slot, 0, CAPACITY - 1) ||
    seats.has(s.id) ||
    [...seats.values()].some((old) => old.slot === s.slot) ||
    !avatar(s.avatarId) ||
    typeof s.connected !== "boolean" ||
    typeof s.bot !== "boolean" ||
    !validSeatPresence(s, s.id)
  )
    return;

  return s.bot
    ? {
        id: s.id,
        name: s.name,
        slot: s.slot,
        avatarId: s.avatarId,
        connected: s.connected,
        bot: true,
      }
    : {
        id: s.id,
        name: s.name,
        slot: s.slot,
        avatarId: s.avatarId,
        connected: s.connected,
        bot: false,
        generation: s.generation as number,
        ...(s.away ? { away: true } : {}),
      };
}
export function readSeats(
  values: readonly unknown[],
): Map<string, SeatRecord> | undefined {
  const seats = new Map<string, SeatRecord>();
  for (const raw of values) {
    const seat = parseSeat(raw, seats);
    if (!seat) return;
    seats.set(seat.id, seat);
  }
  return seats;
}
export function mismatchedSeats(
  simulation: Arena,
  seats: ReadonlyMap<string, SeatRecord>,
) {
  return (
    simulation.keepers.length !== seats.size ||
    simulation.keepers.some((k) => {
      const seat = seats.get(k.id);
      return (
        !seat ||
        seat.slot !== k.slot ||
        (seat.generation ?? 0) !== k.generation ||
        seat.connected !== k.connected ||
        seat.bot !== (k.mind !== null)
      );
    })
  );
}
