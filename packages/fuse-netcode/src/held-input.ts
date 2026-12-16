import {
  entriesForGeneration,
  type LogEntry,
  type StreamEntries,
} from "./game.js";
import type { SeatRecord } from "./management.js";

interface HeldRoom {
  readonly seats: ReadonlyMap<string, SeatRecord>;
  readonly held: Record<string, number>;
}

/** Track presses across this tick while retaining the final command by sequence. */
function readPlayerInput<Entry extends LogEntry>(
  entries: readonly Entry[],
  tick: number,
  readBits: (entry: Entry) => number | undefined,
  held: number,
): readonly [held: number, tapped: number] {
  let tapped = 0;
  let lastSequence = -Infinity;
  for (const entry of entries) {
    if (entry[1] !== tick) continue;
    const bits = readBits(entry);
    if (bits === undefined) continue;
    tapped |= bits;
    // The last logged command wins, even when the stream's entries arrived out of order.
    if (entry[0] >= lastSequence) {
      lastSequence = entry[0];
      held = bits;
    }
  }

  return [held, tapped];
}

/**
 * Fold player inputs for one log tick. A game selects the commands it accepts
 * and supplies fresh bot answers. Only connected players persist held input.
 */
export function foldHeldInput<Entry extends LogEntry>(
  room: HeldRoom,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
  readBits: (entry: Entry) => number | undefined,
) {
  return (
    id: string,
    readBot: () => number,
  ): readonly [held: number, tapped: number] => {
    const seat = room.seats.get(id);
    if (seat?.bot) {
      const bits = readBot();
      delete room.held[id];
      return [bits, 0];
    }
    if (!seat?.connected) {
      delete room.held[id];
      return [0, 0];
    }

    const stream = streams.get(seat.id);
    const entries = entriesForGeneration(stream, seat.generation);

    const result = readPlayerInput(entries, tick, readBits, room.held[id] ?? 0);
    if (result[0]) room.held[id] = result[0];
    else delete room.held[id];
    return result;
  };
}
