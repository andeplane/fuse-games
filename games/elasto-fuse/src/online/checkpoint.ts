import {
  type SeatRecord,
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
  FINISHED,
  decodeWorld,
  encodeWorld,
  isInput,
  isLevel,
} from "../engine/index.js";
import { PLACE_POINTS, validName } from "../basics.js";
import { playerKey, isAvatar, validMatchId } from "./names.js";
import {
  levelsOf,
  order,
  parseSettings,
  MAX_WATCHERS,
  INTERMISSION,
  type Room,
  type Standing,
  type RoomStage,
} from "./match.js";

// ---- checkpoint ----
const STAGES: readonly RoomStage[] = ["lobby", "running", "between", "over"];
const FIELDS = 15;

export function encode(room: Room): unknown[] {
  const checkpoint = encodeCheckpointBase(room);
  checkpoint.push(
    room.round,
    room.standings.map((standing) => [
      standing.points,
      standing.wins,
      standing.finishes,
      standing.deaths,
      standing.clock,
    ]),
    room.pause,
    room.decided
      ? [room.decided.clock, room.decided.winner, [...room.decided.finishers]]
      : null,
    room.world ? encodeWorld(room.world) : null,
    room.simulationTick,
    room.matchStartTick,
    Object.entries(room.progress).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    ),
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
  validLength: (length) => length <= CAPACITY,
  playerKey,
  validName,
  slotAt: (index) => index,
});

const MOST_CLOCK = 0xffff_ffff;
function decodeStandings(
  raw: unknown,
  riders: number,
  rounds: number,
): Standing[] | undefined {
  if (!Array.isArray(raw) || raw.length !== riders) return;
  const standings: Standing[] = [];
  for (const item of raw) {
    if (!Array.isArray(item) || item.length !== 5 || !item.every(uint32))
      return;
    const [points, wins, finishes, deaths, clock] = item as number[];
    if (
      finishes! > rounds ||
      wins! > finishes! ||
      points! > finishes! * PLACE_POINTS[0] ||
      clock! > MOST_CLOCK
    )
      return;
    standings.push({
      points: points!,
      wins: wins!,
      finishes: finishes!,
      deaths: deaths!,
      clock: clock!,
    });
  }
  return standings;
}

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

function currentProgress(
  value: unknown,
  seat: SeatRecord,
): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    uint32(value[0]) &&
    value[0] === seat.generation &&
    isLevel(value[1])
  );
}

function decodeProgress(rawProgress: unknown, seats: Room["seats"]) {
  if (!Array.isArray(rawProgress) || rawProgress.length > CAPACITY) return;
  const progress: Room["progress"] = {};
  for (const row of rawProgress) {
    if (!Array.isArray(row) || row.length !== 2 || !playerKey(row[0])) return;
    const [id, value] = row;
    const seat = seats.get(id);
    if (
      !seat ||
      seat.bot ||
      seat.watcher ||
      Object.hasOwn(progress, id) ||
      !currentProgress(value, seat)
    )
      return;
    progress[id] = [value[0], value[1]];
  }
  return progress;
}

function validDecision(
  roster: Room["roster"],
  state: Pick<
    Room,
    "decided" | "standings" | "matchStartTick" | "simulationTick"
  >,
) {
  const { decided, standings, matchStartTick, simulationTick } = state;
  if (!decided) return true;
  if (decided.clock < matchStartTick || decided.clock > simulationTick)
    return false;
  return decided.winner === roster[order(standings)[0]!]!.id;
}

function validRound(
  match: Pick<Room, "stage" | "play" | "roster">,
  levels: readonly number[],
  state: Pick<
    Room,
    | "world"
    | "decided"
    | "pause"
    | "round"
    | "standings"
    | "matchStartTick"
    | "simulationTick"
  >,
) {
  const { stage, play, roster } = match;
  const { world, pause, round } = state;
  if (world === null) return round === 0 && pause === 0;
  if (
    roster.length === 0 ||
    round >= levels.length ||
    world.level !== levels[round]
  )
    return false;
  if (
    stage === "over" &&
    round !== levels.length - 1 &&
    (play.order === "random" ||
      world.riders.some((rider) => rider.status === FINISHED))
  )
    return false;
  if (
    stage === "between"
      ? pause === 0 || pause > INTERMISSION || round === levels.length - 1
      : pause !== 0
  )
    return false;
  return validDecision(roster, state);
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
  const [
    round,
    rawStandings,
    pause,
    rawDecided,
    rawWorld,
    rawSimulationTick,
    matchStartTick,
    rawProgress,
  ] = fields.slice(CHECKPOINT_HEADER_FIELDS);
  const base = decodeBase(fields, rawSimulationTick, tick);
  if (
    !base ||
    !uint32(matchStartTick) ||
    matchStartTick > base.simulationTick ||
    !uint32(round) ||
    !uint32(pause)
  )
    return;
  const { simulationTick, ...match } = base;
  const progress = decodeProgress(rawProgress, match.seats);
  if (!progress) return;
  const { roster, play } = match;
  const levels = levelsOf(play, base.matchId);
  const standings = decodeStandings(rawStandings, roster.length, levels.length);
  const roundState = decodeRound(base, rawDecided, rawWorld);
  if (!standings || !roundState) return;
  const { decided, world } = roundState;
  if (
    !validRound(match, levels, {
      world,
      decided,
      pause,
      round,
      standings,
      matchStartTick,
      simulationTick,
    })
  )
    return;
  return {
    tick,
    simulationTick,
    matchStartTick,
    ...match,
    progress,
    round,
    standings,
    pause,
    decided,
    world,
  };
}

export function hash(room: Room): string {
  return hashCheckpointJson([room.tick, ...encode(room)]);
}
