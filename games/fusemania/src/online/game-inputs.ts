import {
  compareSeats,
  entriesForGeneration,
  type SeatRecord,
  type StreamEntries,
} from "fuse-netcode";
import { RELEASE, UP, type Input } from "../engine/index.js";
import type { Entry, Room, Hold, OwnEntry } from "./game.js";
import { HOLD_TICKS, PLAY, PICK, READY, LOBBY_READY } from "./game-entries.js";

/** Seats in slot order, watchers excluded. */
export const riders = (room: Room): SeatRecord[] =>
  [...room.seats.values()]
    .filter((seat) => !seat.watcher)
    .sort((a, b) => a.slot - b.slot);

/** The members a held song waits for: every device that is in the room and not done getting the audio. */
export const awaited = (room: Room, hold: Hold): string[] =>
  [...room.seats.values()]
    .filter(
      (seat) =>
        !seat.bot &&
        seat.connected &&
        seat.away !== true &&
        !hold.ready.includes(seat.id),
    )
    .sort(compareSeats)
    .map((seat) => seat.id);
export type Streams = ReadonlyMap<string, StreamEntries<Entry>>;
/** The seat's own entries for this tick, from the stream generation its controls follow, in the order written. */
function ownEntries(
  seat: Pick<SeatRecord, "id" | "generation">,
  streams: Streams,
  tick: number,
): OwnEntry[] {
  const stream = streams.get(seat.id);
  const entries = entriesForGeneration(stream, seat.generation);
  return entries
    .filter(
      (entry): entry is OwnEntry =>
        entry[1] === tick &&
        (entry[2] === PLAY ||
          entry[2] === PICK ||
          entry[2] === READY ||
          entry[2] === LOBBY_READY),
    )
    .sort((a, b) => a[0] - b[0]);
}

export function retainVotes(room: Room) {
  const previousVotes = room.lobbyReady.ids.flatMap((id) => {
    const seat = room.seats.get(id);
    return seat ? [{ id, generation: seat.generation, slot: seat.slot }] : [];
  });
  return () =>
    previousVotes
      .filter((before) => {
        const seat = room.seats.get(before.id);
        return (
          seat?.connected &&
          !seat.watcher &&
          seat.generation === before.generation &&
          seat.slot === before.slot
        );
      })
      .map((seat) => seat.id);
}

export function keepsVote(
  room: Room,
  id: string,
  streams: Streams,
  tick: number,
): boolean {
  const seat = room.seats.get(id)!;
  // A same-tick withdrawal or chart change takes precedence over START.
  return !ownEntries(seat, streams, tick).some(
    (entry) =>
      (entry[2] === PICK &&
        entry[3] !== (room.picks[id] ?? room.settings.chart)) ||
      (entry[2] === LOBBY_READY &&
        entry[3] === room.lobbyReady.revision &&
        entry[4] === seat.slot &&
        !entry[5]),
  );
}

function releaseKeys(room: Room, slot: number, inputs: Input[]) {
  // A seat that went away let go of its keys: its key-up is never heard, so nothing of it stays held.
  const player =
    room.stage === "running" ? room.world?.players[slot] : undefined;
  if (player && room.world)
    for (const [column, down] of player.down.entries())
      if (down !== UP)
        inputs.push({ slot, code: RELEASE + column, ms: room.world.ms });
}

function collectSeatEntry(
  room: Room,
  seat: SeatRecord,
  slot: number,
  entry: OwnEntry,
  ready: Set<string>,
  inputs: Input[],
) {
  if (entry[2] === PICK) {
    const before = room.picks[seat.id] ?? room.settings.chart;
    room.picks[seat.id] = entry[3];
    if (before !== entry[3]) ready.delete(seat.id);
  } else if (entry[2] === LOBBY_READY) {
    if (
      room.stage !== "lobby" ||
      entry[3] !== room.lobbyReady.revision ||
      entry[4] !== seat.slot
    )
      return;
    if (entry[5]) ready.add(seat.id);
    else ready.delete(seat.id);
  } else if (entry[2] === READY) return;
  else if (slot >= 0 && room.stage === "running" && entry[3] === room.epoch)
    inputs.push({ slot, code: entry[4], ms: entry[5] });
}

export function collectInputs(
  room: Room,
  streams: Streams,
  tick: number,
): Input[] {
  const ready = new Set(room.lobbyReady.ids);
  // A pick is a seat's own: it lasts while the seat does.
  for (const id of Object.keys(room.picks))
    if (!room.seats.has(id) || room.seats.get(id)!.watcher)
      delete room.picks[id];
  const inputs: Input[] = [];
  for (const seat of riders(room)) {
    if (seat.bot) continue;
    const slot = room.roster.findIndex((entrant) => entrant.id === seat.id);
    if (!seat.connected) {
      releaseKeys(room, slot, inputs);
      continue;
    }
    for (const entry of ownEntries(seat, streams, tick)) {
      collectSeatEntry(room, seat, slot, entry, ready, inputs);
    }
  }
  room.lobbyReady.ids = [...ready].sort();
  return inputs;
}

function markScreenReady(
  room: Room,
  creatorId: string,
  hold: Hold,
  streams: Streams,
  said: (seat: Pick<SeatRecord, "id" | "generation">) => boolean,
) {
  // A shared screen room's TV is its creator and holds no seat: its own stream speaks for it.
  const tv = room.play.display && !room.seats.has(creatorId);
  if (
    tv &&
    !hold.ready.includes(creatorId) &&
    said({
      id: creatorId,
      generation: streams.get(creatorId)?.generation ?? 0,
    })
  )
    hold.ready.push(creatorId);
  hold.ready = hold.ready
    .filter((id) => room.seats.has(id) || (tv && id === creatorId))
    .sort();
  hold.screen = tv && !hold.ready.includes(creatorId);
}

export function collectReadiness(
  room: Room,
  creatorId: string,
  streams: Streams,
  tick: number,
) {
  const hold = room.stage === "running" ? room.hold : null;
  if (!hold) return;
  // Anyone in the room says so, a watcher and the shared screen too: they hear the song as the riders do.
  const said = (seat: Pick<SeatRecord, "id" | "generation">) =>
    ownEntries(seat, streams, tick).some(
      (entry) => entry[2] === READY && entry[3] === room.epoch,
    );
  for (const seat of room.seats.values())
    if (
      !seat.bot &&
      seat.connected &&
      !hold.ready.includes(seat.id) &&
      said(seat)
    )
      hold.ready.push(seat.id);
  markScreenReady(room, creatorId, hold, streams, said);
  if ((!hold.screen && !awaited(room, hold).length) || hold.ticks >= HOLD_TICKS)
    room.hold = null;
  else hold.ticks++;
}
