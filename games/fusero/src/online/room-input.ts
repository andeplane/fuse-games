import {
  entriesForGeneration,
  type SeatRecord,
  type StreamEntries,
} from "fuse-netcode";
import {
  INPUT_MASK,
  stepWorld,
  validLoadout,
  type World,
} from "../engine/index.js";
import {
  BEGIN_LOADOUT,
  LOADOUT,
  PLAY,
  riders,
  type Entry,
  type Room,
} from "./room-model.js";

interface InputFrame {
  room: Room;
  tick: number;
  streams: ReadonlyMap<string, StreamEntries<Entry>>;
}
type Worm = World["worms"][number];
/** Seat generations fence controls and loadouts against a page's old connection. */
function ownEntries(
  seat: SeatRecord,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): Entry[] {
  const stream = streams.get(seat.id);
  const entries = entriesForGeneration(stream, seat.generation);
  return entries
    .filter((entry) => entry[1] === tick)
    .sort((a, b) => a[0] - b[0]);
}

export function lobbyLoadouts({ room, tick, streams }: InputFrame) {
  // Loadout selection belongs to the lobby as seen before a same-tick START, so the selected weapons enter that match.
  if (room.stage === "lobby")
    for (const seat of riders(room)) {
      if (seat.bot || !seat.connected) continue;
      for (const entry of ownEntries(seat, streams, tick)) {
        if (
          entry[2] === LOADOUT &&
          entry[3] === room.matchId &&
          entry[4] === 0 &&
          validLoadout(entry[5], room.settings)
        )
          room.loadouts[seat.id] = [...entry[5]];
      }
    }
}

export function releaseReplacedSeats(
  room: Room,
  generations: ReadonlyMap<string, SeatRecord["generation"]>,
) {
  for (const seat of room.seats.values()) {
    if (generations.get(seat.id) === seat.generation) continue;
    delete room.held[seat.id];
    delete room.pendingPressed[seat.id];
    const worm = room.world?.worms.find(
      (candidate) => candidate.id === seat.id,
    );
    if (worm && !worm.ai) worm.input = 0;
  }
}

function acceptLoadouts(
  { room, tick, streams }: InputFrame,
  seat: SeatRecord,
  worm: Worm,
  selectionSequence: Map<string, number>,
) {
  for (const entry of ownEntries(seat, streams, tick)) {
    if (
      (entry[2] !== BEGIN_LOADOUT && entry[2] !== LOADOUT) ||
      entry[3] !== room.matchId ||
      entry[4] !== room.round
    )
      continue;
    if (entry[2] === BEGIN_LOADOUT) worm.weaponsReady = false;
    else {
      if (worm.weaponsReady || !validLoadout(entry[5], room.play)) continue;
      for (let slot = 0; slot < 5; slot++)
        worm.slots[slot]!.weaponId = entry[5][slot]!;
      room.loadouts[seat.id] = [...entry[5]];
      worm.weaponsReady = true;
    }
    for (const slot of worm.slots) {
      slot.charge = 1;
      slot.reloading = false;
      slot.lastFire = 0;
    }
    worm.weapon = 0;
    worm.input = 0;
    delete room.held[seat.id];
    delete room.pendingPressed[seat.id];
    selectionSequence.set(seat.id, entry[0]);
  }
}

function runningLoadouts(frame: InputFrame, world: World) {
  const { room } = frame;
  const selectionSequence = new Map<string, number>();
  for (const seat of riders(room)) {
    if (seat.bot || !seat.connected) continue;
    const worm = world.worms.find((candidate) => candidate.id === seat.id);
    if (!worm) continue;
    acceptLoadouts(frame, seat, worm, selectionSequence);
  }
  return selectionSequence;
}

function sampleControls(
  { room, streams, tick }: InputFrame,
  worm: Worm,
  selectionSequence: ReadonlyMap<string, number>,
) {
  const seat = room.seats.get(worm.id);
  let bits = 0,
    tapped = 0;
  if (seat?.connected && !seat.bot && !seat.watcher && worm.weaponsReady) {
    bits = room.held[worm.id] ?? 0;
    tapped = room.pendingPressed[worm.id] ?? 0;
    for (const entry of ownEntries(seat, streams, tick))
      if (
        entry[2] === PLAY &&
        entry[0] > (selectionSequence.get(worm.id) ?? 0) &&
        entry[3] === room.matchId &&
        entry[4] === room.round
      ) {
        const next = entry[5] & INPUT_MASK;
        // Native key-up clears the sampled edge history even between physics pulses.
        // A subsequent press must still be down-once when the next pulse samples it.
        worm.input &= next;
        tapped |= next & ~bits;
        bits = next;
      }
  } else if (!worm.ai) worm.input = 0;
  if (bits && !seat?.bot) room.held[worm.id] = bits;
  else delete room.held[worm.id];
  if (tapped) room.pendingPressed[worm.id] = tapped;
  else delete room.pendingPressed[worm.id];

  return { bits, tapped };
}

export function advanceMatch(frame: InputFrame, world: World, count: number) {
  const { room } = frame;
  const selectionSequence = runningLoadouts(frame, world);
  const held = new Map<string, number>(),
    first = new Map<string, number>();
  for (const worm of world.worms) {
    const { bits, tapped } = sampleControls(frame, worm, selectionSequence);
    held.set(worm.id, bits);
    first.set(worm.id, bits | tapped);
  }

  let firstPhysicsPulse = true;
  for (let step = 0; step < count; step++) {
    const previousPhysicsMs = world.lastClientPhysicsMs;
    stepWorld(world, firstPhysicsPulse ? first : held);
    if (world.lastClientPhysicsMs !== previousPhysicsMs) {
      firstPhysicsPulse = false;
      room.pendingPressed = {};
    }
  }
  if (world.phase === "done") {
    room.stage = "over";
    room.winner = world.winner ?? "";
    room.held = {};
    room.pendingPressed = {};
  }
}
