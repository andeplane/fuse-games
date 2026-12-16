import {
  applyManagementTick,
  foldHeldInput,
  type StreamEntries,
} from "fuse-netcode";
import {
  DOWN,
  INPUT_MASK,
  LEFT,
  RIGHT,
  STEPS_PER_TICK,
  UP,
  isInput,
  paceTick,
  stepWorld,
  stepsPerTick,
  winnerOf,
  type World,
} from "../engine/index.js";
import {
  type Room,
  riders,
  PLAY,
  SIDE,
  type Entry,
  type BotInput,
  idleBot,
} from "./room.js";
import { lifecycle, changeSides } from "./seating.js";

/**
 * What the tick's first step sees: everything held at its end plus everything pressed and let go inside it, so a tap
 * shorter than a tick is still a press. Where the two disagree along the stick, what is held at the end wins.
 */
export function firstStepBits(held: number, tapped: number): number {
  let bits = held | tapped;
  if ((bits & (LEFT | RIGHT)) === (LEFT | RIGHT))
    bits = (bits & ~(LEFT | RIGHT)) | (held & (LEFT | RIGHT));
  if ((bits & (UP | DOWN)) === (UP | DOWN))
    bits = (bits & ~(UP | DOWN)) | (held & (UP | DOWN));
  return bits;
}

/**
 * Micro-steps the next log tick runs: the engine's answer in a match (`stepsPerTick`, the count `paceTick` then
 * gives the fold), the plain six everywhere else. Slow motion runs fewer, and never fewer than one.
 */
export const MAX_STEPS_PER_TICK = STEPS_PER_TICK;
export const steps = (room: Room): number =>
  room.stage === "running" && room.world
    ? stepsPerTick(room.world)
    : STEPS_PER_TICK;

function decide(room: Room, world: World, clock: number): void {
  const slot = winnerOf(world);
  if (slot === -1) return;
  const first = world.riders[slot];
  if (!first) return;
  room.stage = "over";
  // The match is done with its controls: the next one starts with nothing held.
  room.held = {};
  room.decided = {
    clock,
    winner: first.id,
    side: slot,
    finishers: room.roster
      .filter((entrant) => {
        const seat = room.seats.get(entrant.id);
        return !entrant.bot && seat && (seat.connected || seat.away === true);
      })
      .map((entrant) => entrant.id)
      .sort(),
  };
}

type Streams = ReadonlyMap<string, StreamEntries<Entry>>;
function lobbySides(room: Room, streams: Streams, tick: number) {
  if (room.stage !== "lobby" || !(room.settings.size > 1)) return;
  for (const seat of riders(room)) {
    if (seat.bot || !seat.connected) continue;
    const stream = streams.get(seat.id);
    if (!stream || stream.generation !== seat.generation) continue;
    if (
      stream.entries.some(
        (entry) =>
          entry[1] === tick && entry[2] === SIDE && entry[3] === room.matchId,
      )
    )
      changeSides(room, seat);
  }
}
function playerInput(
  room: Room,
  world: World,
  streams: Streams,
  tick: number,
  bot: BotInput,
) {
  const input = foldHeldInput(room, streams, tick, (entry) =>
    entry[2] === PLAY && entry[3] === room.matchId
      ? entry[4] & INPUT_MASK
      : undefined,
  );
  const held = new Map<string, number>(),
    first = new Map<string, number>();
  for (const rider of world.riders) {
    const [bits, tapped] = input(rider.id, () => {
      const answer = bot(world, rider);
      return isInput(answer) ? answer : 0;
    });
    held.set(rider.id, bits);
    first.set(rider.id, firstStepBits(bits, tapped));
  }
  return { held, first };
}
export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  bot: BotInput = idleBot,
): never[] {
  const tick = room.tick + 1;
  const count = steps(room),
    paced = room.stage === "running" ? room.world : null;
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  lobbySides(room, streams, tick);
  const world = room.world;
  if (room.stage === "running" && world) {
    // The world `steps` read sets its pace for this tick and runs the same count. A match that began on this tick
    // is in its countdown, which runs the plain six that `steps` gave for the room it replaced.
    if (world === paced) paceTick(world);
    const { held, first } = playerInput(room, world, streams, tick, bot);
    for (let step = 0; step < count; step++)
      stepWorld(world, step === 0 ? first : held);
    if (world.phase === "over")
      decide(room, world, room.simulationTick + count);
  }
  room.tick = tick;
  room.simulationTick += count;
  return [];
}
