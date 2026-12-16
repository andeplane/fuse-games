import {
  unpackControls,
  ITEM,
  CONTROLS,
  type FuseDriversEntry,
} from "./entries.js";
import {
  type SeatRecord,
  type StreamEntries,
  entriesForGeneration,
} from "fuse-netcode";
import { NEUTRAL_INPUT, type TruckInput } from "./sim/input.js";
import { players, type FuseDriversRoom } from "./room.js";

export type Streams = ReadonlyMap<string, StreamEntries<FuseDriversEntry>>;
/** A seat's entries for this tick, read from the stream generation that seat follows. */
export function seatEntries(
  seat: SeatRecord,
  streams: Streams,
  tick: number,
): FuseDriversEntry[] {
  const stream = streams.get(seat.id);
  const entries = entriesForGeneration(stream, seat.generation);
  return entries.filter((entry) => entry[1] === tick);
}

function updateControls(
  room: FuseDriversRoom,
  seat: SeatRecord,
  entries: readonly FuseDriversEntry[],
) {
  let pressed = false;
  for (const entry of entries) {
    if (
      entry[2] !== CONTROLS ||
      entry[3] !== room.matchId ||
      entry[4] !== room.round
    )
      continue;
    const last = room.controls[seat.id] ?? 0;
    if (seat.connected && entry[5] & ITEM && !(last & ITEM)) pressed = true;
    room.controls[seat.id] = entry[5];
  }
  if (!seat.connected) room.controls[seat.id] = 0;
  return pressed;
}

export function readControls(
  room: FuseDriversRoom,
  streams: Streams,
  tick: number,
) {
  const grid = players(room);
  const pressed = new Set<string>();
  for (const seat of grid) {
    if (seat.bot) continue;
    if (updateControls(room, seat, seatEntries(seat, streams, tick)))
      pressed.add(seat.id);
  }
  const inputs: TruckInput[] = room.grid.map((id) => {
    const seat = room.seats.get(id);
    if (!seat || !seat.bot) return unpackControls(room.controls[id] ?? 0);
    return NEUTRAL_INPUT;
  });
  const botSlots = room.grid.map((id) => room.seats.get(id)?.bot === true);
  const itemPresses = pressed.size
    ? room.grid.map((id) => pressed.has(id))
    : undefined;
  return { inputs, botSlots, itemPresses };
}
