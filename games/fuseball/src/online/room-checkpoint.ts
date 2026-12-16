import {
  encodeCheckpointBase,
  createCheckpointRoundDecoder,
  hashCheckpointJson,
  createRosterDecoder,
  decodeHumanFinishers,
  createSeatListDecoder,
  createHeldInputDecoder,
  createCheckpointBaseDecoder,
  CHECKPOINT_HEADER_FIELDS,
  uint32,
} from "fuse-netcode";
import {
  CAPACITY,
  decodeWorld,
  encodeWorld,
  isInput,
  winnerOf,
} from "../engine/index.js";
import { validName } from "../basics.js";
import { isAvatar, playerKey, validMatchId } from "./names.js";
import {
  type Room,
  parseSettings,
  MAX_WATCHERS,
  type RoomStage,
  type Entrant,
  type Decided,
} from "./room.js";
import { sideOf } from "./seating.js";
import { MAX_STEPS_PER_TICK } from "./room-tick.js";

const MIN_STEPS_PER_TICK = 1;
// ---- checkpoint ----
const STAGES: readonly RoomStage[] = ["lobby", "running", "over"];
const FIELDS = 10,
  DECIDED_FIELDS = 4;

export function encode(room: Room): unknown[] {
  const checkpoint = encodeCheckpointBase(room);
  checkpoint.push(
    room.decided
      ? [
          room.decided.clock,
          room.decided.winner,
          [...room.decided.finishers],
          room.decided.side,
        ]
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
  validLength: (length) => length <= CAPACITY && length % 2 === 0,
  playerKey,
  validName,
  slotAt: sideOf,
});

function decodeDecided(
  raw: unknown,
  roster: readonly Entrant[],
): Decided | null | undefined {
  if (raw === null) return null;
  if (!Array.isArray(raw) || raw.length !== DECIDED_FIELDS) return;
  const [clock, winner, rawFinishers, side] = raw as unknown[];
  if (
    !uint32(clock) ||
    clock === 0 ||
    (side !== 0 && side !== 1) ||
    // The side's first rider stands for it.
    roster[side]?.id !== winner
  )
    return;
  const finishers = decodeHumanFinishers(rawFinishers, roster);
  if (!finishers) return;
  return { clock, winner: winner as string, side, finishers };
}

const decodeBase = createCheckpointBaseDecoder({
  stages: STAGES,
  minStepsPerTick: MIN_STEPS_PER_TICK,
  maxStepsPerTick: MAX_STEPS_PER_TICK,
  validMatchId,
  parseSettings,
  decodeSeats,
  decodeHeld,
  decodeRoster,
});

const decodeRound = createCheckpointRoundDecoder({
  decodeDecided,
  decodeWorld,
  players: (world) => world.riders,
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
    (world.riders.length !== 2 * play.size ||
      world.mapId !== play.mapId ||
      world.seed !== play.seed ||
      (decided &&
        (decided.clock > simulationTick || decided.side !== winnerOf(world))))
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
