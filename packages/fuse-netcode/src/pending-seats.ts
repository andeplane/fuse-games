import type { Seat, LogEntry } from "./game.js";
import {
  JOIN,
  BOT,
  LEAVE,
  SPECTATOR,
  type ManagementEntry,
} from "./management.js";

export interface PendingSeats {
  slots: Set<number>;
  freed: Set<string>;
  ids: Set<string>;
  seats: number;
  /** Net watchers this replica has logged but not yet folded, so one past the limit is refused before the last applies. */
  watchers: number;
}

/** A seat move frees the old slot and reserves the new one even before its tick is folded. */
function reserve(pending: PendingSeats, slot: number, id: string) {
  pending.slots.add(slot);
  pending.ids.add(id);
  pending.seats++;
}

function consider(
  pending: PendingSeats,
  entry: ManagementEntry,
  seat: (id: string) => Seat | undefined,
) {
  switch (entry[2]) {
    case JOIN: {
      const seated = seat(entry[3]);
      if (!seated || seated.watcher || seated.slot !== entry[5])
        reserve(pending, entry[5], entry[3]);
      return;
    }
    case BOT:
      if (entry[3] === "add") reserve(pending, entry[6], entry[4]);
      return;
    case LEAVE: {
      // A departing watcher frees no seat.
      const leaving = seat(entry[3]);
      if (leaving && !leaving.watcher) {
        pending.freed.add(entry[3]);
        pending.seats--;
      }
      return;
    }
    case SPECTATOR:
      if (entry[3] === "join") {
        pending.ids.add(entry[4]);
        pending.watchers++;
      } else pending.watchers--;
  }
}

export function pendingSeats(
  entries: Iterable<LogEntry>,
  tick: () => number,
  seat: (id: string) => Seat | undefined,
): PendingSeats {
  const pending: PendingSeats = {
    slots: new Set(),
    freed: new Set(),
    ids: new Set(),
    seats: 0,
    watchers: 0,
  };
  for (const own of entries) {
    if (own[1] <= tick()) continue;
    // The own stream accepts only entries that passed the game's shape guard.
    consider(pending, own as ManagementEntry, seat);
  }
  return pending;
}

export function findSlot(
  capacity: number,
  seats: Seat[],
  pending: PendingSeats,
  requestedSlot: unknown,
): number | undefined {
  const taken = new Set([
    ...seats
      .filter((player) => !pending.freed.has(player.id))
      .map((player) => player.slot),
    ...pending.slots,
  ]);
  if (requestedSlot !== undefined) {
    if (
      typeof requestedSlot !== "number" ||
      !Number.isInteger(requestedSlot) ||
      requestedSlot < 0 ||
      requestedSlot >= capacity ||
      taken.has(requestedSlot)
    )
      return -1;
    return requestedSlot;
  }
  return Array.from({ length: capacity }, (_, slot) => slot).find(
    (slot) => !taken.has(slot),
  );
}

export function reclaimableSeat(
  capacity: number,
  seats: Seat[],
  pending: PendingSeats,
): Seat | undefined {
  // An absent seat first, then an away one: a hidden page keeps its seat unless the room is full and a joiner asks
  // for it outside a running round (§12), which bounds how long one can hold a seat.
  const reclaimable = (player: Seat) =>
    player.slot < capacity &&
    !player.connected &&
    !pending.freed.has(player.id);
  return (
    seats.find((player) => reclaimable(player) && !player.away) ??
    seats.find(reclaimable)
  );
}
