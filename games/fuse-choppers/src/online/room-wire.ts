import {
  checkpointEntries,
  hashCheckpointJson,
  createSeatListDecoder,
  uint32,
  type Stage,
} from "fuse-netcode";
import {
  CAPACITY,
  STEPS_PER_TICK,
  chopperId,
  decodeWorld,
  encodeWorld,
  isInput,
  parseSettings,
  type Settings,
  type World,
} from "../engine/index.js";
import { isAvatar, playerKey, validMatchId, validName } from "./names.js";
import { parsePastMatches } from "./history.js";
import type { Room, RoundResult, Placing } from "./game.js";

/** Log ticks the scoreboard shows between two rounds. */
export const BETWEEN_TICKS = 50;
export const MAX_WATCHERS = 5;
/** The most rounds a match plays: past it the leader wins. */
export const maxRounds = (settings: Settings): number =>
  settings.wins * CAPACITY + 3;

export const MAX_STEPS_PER_TICK = STEPS_PER_TICK * 6;

const plain = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function decodePlacing(raw: unknown): Placing | undefined {
  if (!plain(raw) || Object.keys(raw).length !== 6) return;
  const { id, name, slot, bot, state, lasted } = raw;
  if (
    !chopperId(id) ||
    !validName(name) ||
    !uint32(slot) ||
    slot >= CAPACITY ||
    typeof bot !== "boolean" ||
    (state !== "flying" && state !== "crashed" && state !== "escaped") ||
    !uint32(lasted)
  )
    return;
  return { id, name, slot, bot, state, lasted };
}

const counts = (
  raw: unknown,
  max: number,
): Record<string, number> | undefined => {
  if (!Array.isArray(raw) || raw.length > max) return;
  const out: Record<string, number> = {};
  for (const pair of raw) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !playerKey(pair[0]) ||
      Object.hasOwn(out, pair[0]) ||
      !uint32(pair[1]) ||
      pair[1] === 0
    )
      return;
    out[pair[0]] = pair[1];
  }
  return out;
};

function validFinishers(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= CAPACITY &&
    new Set(value).size === value.length &&
    value.every((id) => typeof id === "string" && playerKey(id))
  );
}
function decodeResult(raw: unknown, tick: number): RoundResult | undefined {
  if (
    !plain(raw) ||
    Object.keys(raw).length !== 5 ||
    !uint32(raw.round) ||
    !uint32(raw.tick) ||
    raw.tick > tick ||
    !validFinishers(raw.finishers) ||
    typeof raw.winner !== "string" ||
    !Array.isArray(raw.placings) ||
    raw.placings.length > CAPACITY
  )
    return;
  const placed = raw.placings.map(decodePlacing);
  if (
    placed.some((p) => !p) ||
    raw.finishers.some((id) => !placed.some((p) => p?.id === id && !p.bot))
  )
    return;
  return {
    round: raw.round,
    tick: raw.tick,
    finishers: [...raw.finishers] as string[],
    winner: raw.winner,
    placings: placed as Placing[],
  };
}
function decodeResults(rawResults: unknown[], tick: number) {
  const results: RoundResult[] = [];
  for (const raw of rawResults) {
    const result = decodeResult(raw, tick);
    if (!result) return;
    results.push(result);
  }
  return results;
}

function sameRules(world: World, play: Settings) {
  return (
    world.lift === play.lift &&
    world.combat === play.combat &&
    world.powerUps === play.powerUps
  );
}

function consistentRoom(
  { stage, round, world, winner, held, resumeAt, tick, play, results }: Room,
  pause: number,
) {
  // The lobby has no round and no world; a round in play or between rounds has both; only a finished match has a
  // winner (a match of nothing but draws ends with none).
  if (
    (stage === "lobby") !== (round === 0) ||
    (stage === "lobby" && world !== null) ||
    ((stage === "running" || stage === "between") && world === null) ||
    (winner !== "" && stage !== "over") ||
    Object.keys(held).some((id) => !world?.choppers.some((c) => c.id === id)) ||
    // Between rounds, the next one is due within the break; the round's world keeps the match's rules; every
    // chopper and placing names a member id that is safe as a record key.
    !validPause(stage, tick, resumeAt, pause) ||
    (world && !sameRules(world, play)) ||
    world?.choppers.some((c) => !playerKey(c.id)) ||
    results.some((r) => r.placings.some((p) => !playerKey(p.id)))
  )
    return false;
  return true;
}

function validClock(
  simulationTick: unknown,
  tick: number,
): simulationTick is number {
  return (
    uint32(simulationTick) &&
    simulationTick >= tick * STEPS_PER_TICK &&
    simulationTick <= tick * MAX_STEPS_PER_TICK
  );
}
function validPause(
  stage: Stage,
  tick: number,
  resumeAt: number,
  pause: number,
) {
  return stage !== "between" || (resumeAt > tick && resumeAt <= tick + pause);
}
// ---- checkpoint ----
const STAGES: readonly Stage[] = ["lobby", "running", "between", "over"];
export function encode(room: Room): unknown[] {
  return [
    room.matchId,
    room.round,
    room.stage,
    { ...room.settings },
    [...room.seats.values()]
      .sort((a, b) => a.slot - b.slot || (a.id < b.id ? -1 : 1))
      .map((seat) => ({ ...seat })),
    { ...room.play },
    checkpointEntries(room.wins),
    room.results.map((result) => ({
      round: result.round,
      tick: result.tick,
      finishers: [...result.finishers],
      winner: result.winner,
      placings: result.placings.map((p) => ({ ...p })),
    })),
    room.winner,
    room.resumeAt,
    checkpointEntries(room.held),
    room.world ? encodeWorld(room.world) : null,
    room.simulationTick,
    structuredClone(room.pastMatches),
  ];
}

const decodeSeats = createSeatListDecoder({
  capacity: CAPACITY,
  maxWatchers: MAX_WATCHERS,
  playerKey,
  validName,
  validAvatar: isAvatar,
});

function readHeader(fields: readonly unknown[], tick: number) {
  if (fields.length !== 14 || !uint32(tick)) return;
  const [
    matchId,
    round,
    stage,
    rawSettings,
    rawSeats,
    rawPlay,
    rawWins,
    rawResults,
    winner,
    resumeAt,
    rawHeld,
    rawWorld,
    simulationTick,
    rawPastMatches,
  ] = fields;
  const settings = parseSettings(rawSettings),
    play = parseSettings(rawPlay);
  const pastMatches = parsePastMatches(rawPastMatches, tick);
  if (!pastMatches) return;
  if (
    !validMatchId(matchId) ||
    !validClock(simulationTick, tick) ||
    !uint32(round) ||
    !STAGES.includes(stage as Stage) ||
    !settings ||
    !play ||
    typeof winner !== "string" ||
    !uint32(resumeAt) ||
    !Array.isArray(rawResults) ||
    rawResults.length > maxRounds(play)
  )
    return;

  return {
    matchId,
    round,
    stage: stage as Stage,
    settings,
    rawSeats,
    play,
    rawWins,
    rawResults,
    winner,
    resumeAt,
    rawHeld,
    rawWorld,
    simulationTick,
    pastMatches,
  };
}

export function decode(
  fields: readonly unknown[],
  tick: number,
): Room | undefined {
  const header = readHeader(fields, tick);
  if (!header) return;
  const {
    matchId,
    round,
    stage,
    settings,
    rawSeats,
    play,
    rawWins,
    rawResults,
    winner,
    resumeAt,
    rawHeld,
    rawWorld,
    simulationTick,
    pastMatches,
  } = header;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;
  const wins = counts(rawWins, maxRounds(play)),
    held = counts(rawHeld, CAPACITY);
  if (!wins || !held || Object.values(held).some((bits) => !isInput(bits)))
    return;

  const results = decodeResults(rawResults, tick);
  if (!results) return;
  const world = rawWorld === null ? null : decodeWorld(rawWorld);
  if (world === undefined) return;
  const room: Room = {
    tick,
    simulationTick,
    matchId,
    round,
    stage,
    seats,
    settings,
    play,
    wins,
    results,
    pastMatches,
    winner,
    resumeAt,
    held,
    world,
  };

  return consistentRoom(room, BETWEEN_TICKS) ? room : undefined;
}

export function hash(room: Room): string {
  return hashCheckpointJson([room.tick, ...encode(room)]);
}
