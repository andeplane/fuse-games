import {
  encodeCheckpointBase,
  createCheckpointRoundDecoder,
  hashCheckpointJson,
  createRosterDecoder,
  decodeSingleWinner as decodeDecided,
  createSeatListDecoder,
  createHeldInputDecoder,
  createCheckpointBaseDecoder,
  CHECKPOINT_HEADER_FIELDS,
  uint32,
} from "fuse-netcode";
import {
  CAPACITY,
  STEPS_PER_TICK,
  decodeWorld,
  encodeWorld,
  isInput,
  winnerOf,
} from "../engine/index.js";
import { validName } from "../basics.js";
import { isAvatar, playerKey, validMatchId } from "./names.js";
import { MAX_WATCHERS, parseSettings, seatsFor } from "./settings.js";
import type { Room, RoomStage } from "./game.js";

const STAGES: readonly RoomStage[] = ["lobby", "running", "over"];
const FIELDS = 10;

export function encode(room: Room): unknown[] {
  const checkpoint = encodeCheckpointBase(room);
  checkpoint.push(
    room.decided
      ? [room.decided.clock, room.decided.winner, [...room.decided.finishers]]
      : null,
    room.world ? encodeWorld(room.world) : null,
    room.simulationTick,
  );
  return checkpoint;
}

const decodeSeats = createSeatListDecoder({
  capacity: CAPACITY,
  maxWatchers: MAX_WATCHERS,
  playerKey,
  validName,
  validAvatar: isAvatar,
});

const decodeHeld = createHeldInputDecoder({
  capacity: CAPACITY,
  playerKey,
  isInput,
});

const decodeRoster = createRosterDecoder({
  validLength: (length) =>
    length === 0 || length === 2 || length === 4 || length === 6,
  playerKey,
  validName,
  slotAt: (index) => index,
});

const decodeBase = createCheckpointBaseDecoder({
  stages: STAGES,
  minStepsPerTick: STEPS_PER_TICK,
  validMatchId,
  parseSettings,
  decodeSeats,
  decodeHeld,
  decodeRoster,
});

const decodeRound = createCheckpointRoundDecoder({
  decodeDecided,
  decodeWorld,
  players: (world) => world.blobs,
});

/**
 * The room a checkpoint describes, or nothing: every field is checked on its own and against the others, and the
 * room is built only once all of them hold, so a refused checkpoint leaves no half-read state behind.
 */
export function decode(
  fields: readonly unknown[],
  tick: number,
): Room | undefined {
  if (fields.length !== FIELDS || !uint32(tick)) return;
  const [rawDecided, rawWorld, rawSimulationTick] = fields.slice(
    CHECKPOINT_HEADER_FIELDS,
  );
  const base = decodeBase(fields, rawSimulationTick, tick);
  if (!base) return;
  const { roster, play, simulationTick } = base;
  const roundState = decodeRound(base, rawDecided, rawWorld);
  if (!roundState) return;
  const { decided, world } = roundState;
  if (
    world &&
    (roster.length !== seatsFor(play) ||
      world.scoring !== play.scoring ||
      world.format !== play.format ||
      (decided &&
        (decided.clock > simulationTick ||
          decided.winner !== roster[Math.max(winnerOf(world), 0)]!.id)))
  )
    return;
  return {
    tick,
    ...base,
    decided,
    world,
  };
}

export function hash(room: Room): string {
  return hashCheckpointJson([room.tick, ...encode(room)]);
}
