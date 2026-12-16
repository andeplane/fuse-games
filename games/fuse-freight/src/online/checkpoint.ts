import {
  checkpointEntries,
  hashCheckpointJson,
  createSeatListDecoder,
  uint32,
  type Stage,
} from "fuse-netcode";
import {
  CAPACITY,
  STEPS_PER_SECOND,
  decodeWorld,
  encodeWorld,
  isInput,
  parseSettings,
} from "../engine/index.js";
import { isAvatar, playerKey, validMatchId, validName } from "./names.js";
import { parsePastMatches } from "./history.js";
import {
  BETWEEN_TICKS,
  MAX_WATCHERS,
  decided,
  leaders,
  maxRounds,
} from "./standings.js";
import { decodeResults, ids } from "./round-checkpoint.js";
import type { Room } from "./game.js";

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
      winners: [...result.winners],
      placings: result.placings.map((p) => ({ ...p })),
    })),
    [...room.winners],
    room.resumeAt,
    checkpointEntries(room.held),
    room.world ? encodeWorld(room.world) : null,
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
function decodeHeader(fields: readonly unknown[], tick: number) {
  if (fields.length !== 13 || !uint32(tick)) return;
  const [
    matchId,
    round,
    stage,
    rawSettings,
    rawSeats,
    rawPlay,
    rawWins,
    rawResults,
    rawWinners,
    resumeAt,
    rawHeld,
    rawWorld,
    rawPastMatches,
  ] = fields;
  const settings = parseSettings(rawSettings),
    play = parseSettings(rawPlay);
  const pastMatches = parsePastMatches(rawPastMatches, tick);
  if (!pastMatches) return;
  if (
    !validMatchId(matchId) ||
    !uint32(round) ||
    !STAGES.includes(stage as Stage) ||
    !settings ||
    !play ||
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
    play,
    resumeAt,
    pastMatches,
    rawSeats,
    rawWins,
    rawHeld,
    rawWinners,
    rawResults,
    rawWorld,
  };
}

function validStage({
  stage,
  round,
  world,
  wins,
  winners,
  results,
  play,
}: Room): boolean {
  // The lobby has no world, and an active round has no result until the whistle.
  if (
    (stage === "lobby") !== (round === 0) ||
    (stage === "lobby") !== (world === null)
  )
    return false;
  const played = stage === "running" ? round - 1 : round;
  if (
    round > maxRounds(play) ||
    results.length !== played ||
    results.some((result, i) => result.round !== i + 1)
  )
    return false;
  if ((stage === "between" || stage === "over") && world?.phase !== "outro")
    return false;
  if (stage === "over")
    return (
      decided(wins, results, play) &&
      winners.join() === leaders(wins, results).join()
    );
  if (winners.length) return false;
  return stage === "lobby" || !decided(wins, results, play);
}

function validRound({
  held,
  world,
  play,
  stage,
  resumeAt,
  tick,
}: Room): boolean {
  if (Object.keys(held).some((id) => !world?.trains.some((t) => t.id === id)))
    return false;
  if (
    stage === "between" &&
    (resumeAt <= tick || resumeAt > tick + BETWEEN_TICKS)
  )
    return false;
  if (world && world.length !== play.seconds * STEPS_PER_SECOND) return false;
  return !world?.trains.some((t) => !playerKey(t.id));
}

export function decode(
  fields: readonly unknown[],
  tick: number,
): Room | undefined {
  const header = decodeHeader(fields, tick);
  if (!header) return;
  const {
    matchId,
    round,
    stage,
    settings,
    play,
    resumeAt,
    pastMatches,
    rawSeats,
    rawWins,
    rawHeld,
    rawWinners,
    rawResults,
    rawWorld,
  } = header;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;
  const wins = counts(rawWins, maxRounds(play) * CAPACITY),
    held = counts(rawHeld, CAPACITY),
    winners = ids(rawWinners, maxRounds(play) * CAPACITY);
  if (
    !wins ||
    !held ||
    !winners ||
    Object.values(held).some((bits) => !isInput(bits))
  )
    return;

  const results = decodeResults(rawResults, tick, wins);
  if (!results) return;
  const world = rawWorld === null ? null : decodeWorld(rawWorld);
  if (world === undefined) return;
  const room: Room = {
    tick,
    matchId,
    round,
    stage,
    seats,
    settings,
    play,
    wins,
    results,
    pastMatches,
    winners,
    resumeAt,
    held,
    world,
  };
  if (!validStage(room) || !validRound(room)) return;
  return room;
}
export function hash(room: Room): string {
  return hashCheckpointJson([room.tick, ...encode(room)]);
}
