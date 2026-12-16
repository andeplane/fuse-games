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
  MIN_RIDERS,
  STEPS_PER_TICK,
  decodeWorld,
  encodeWorld,
  isInput,
  slotsOf,
  winnersOf,
  type Rules,
} from "../engine/index.js";
import { validName } from "../basics.js";
import { isAvatar, playerKey, validMatchId } from "./names.js";
import {
  type Room,
  type RoomStage,
  type Entrant,
  type Decided,
  MAX_WATCHERS,
  rulesOf,
  parseSettings,
} from "./room.js";

// ---- checkpoint ----
const STAGES: readonly RoomStage[] = ["lobby", "running", "over"];
const FIELDS = 10;

export function encode(room: Room): unknown[] {
  const checkpoint = encodeCheckpointBase(room);
  checkpoint.push(
    room.decided
      ? [
          room.decided.clock,
          [...room.decided.winners],
          [...room.decided.finishers],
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
  validLength: (length) =>
    length === 0 || (length >= MIN_RIDERS && length <= CAPACITY),
  playerKey,
  validName,
  slotAt: (index) => index,
});

function decodeDecided(
  raw: unknown,
  roster: readonly Entrant[],
): Decided | null | undefined {
  if (raw === null) return null;
  if (!Array.isArray(raw) || raw.length !== 3) return;
  const [clock, winners, rawFinishers] = raw as unknown[];
  if (
    !uint32(clock) ||
    clock === 0 ||
    !Array.isArray(winners) ||
    winners.length < 1 ||
    winners.length > roster.length
  )
    return;
  // In lane order and without repeats, as the fold writes them.
  const won: string[] = [];
  let lane = -1;
  for (const id of winners as unknown[]) {
    const entrant = roster.find((known) => known.id === id);
    if (!entrant || entrant.slot <= lane) return;
    lane = entrant.slot;
    won.push(entrant.id);
  }
  const finishers = decodeHumanFinishers(rawFinishers, roster);
  if (!finishers) return;
  return { clock, winners: won, finishers };
}

const sameRules = (a: Rules, b: Rules): boolean =>
  a.hits === b.hits &&
  a.seconds === b.seconds &&
  a.pace === b.pace &&
  a.target === b.target &&
  a.recover === b.recover &&
  a.double === b.double &&
  a.tall === b.tall &&
  a.boss === b.boss &&
  a.glide === b.glide;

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
  players: (world) => world.riders,
});

function winnersMatch(
  world: NonNullable<Room["world"]>,
  decided: Decided,
  { simulationTick, roster }: Pick<Room, "simulationTick" | "roster">,
) {
  const won = slotsOf(winnersOf(world), world.riders.length);
  return (
    decided.clock <= simulationTick &&
    decided.winners.length === won.length &&
    decided.winners.every((id, index) => id === roster[won[index]!]!.id)
  );
}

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
  const roundState = decodeRound(base, rawDecided, rawWorld);
  if (!roundState) return;
  const { decided, world } = roundState;
  if (world) {
    if (!sameRules(world.rules, rulesOf(base.play))) return;
    if (decided && !winnersMatch(world, decided, base)) return;
  }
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
