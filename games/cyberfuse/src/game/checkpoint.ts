import { hashCheckpointJson, uint32, type Stage } from "fuse-netcode";
import { parseHistoryReceipts } from "fuse-platform/history-api";
import {
  DOGFIGHT_WIN_TARGET,
  MAX_DOGFIGHT_ROUNDS,
  standings,
} from "./result.js";
import { parseCyberfuseStats } from "./stats.js";
import { isMissionState } from "../sim/index.js";
import { CAMPAIGNS, DOGFIGHTS } from "../campaign/index.js";
import { CAPACITY, isBotId, validName, parseSettings } from "./basics.js";
import {
  bySlot,
  playerKey,
  validMatchId,
  seedFor,
  type CyberfuseRoom,
  type Operative,
} from "./rules.js";

import {
  decodeSeats,
  decodeRoster,
  decodeLoadouts,
  decodeHeld,
  type RoomHeader,
} from "./participants.js";

export function encodeRoom(r: CyberfuseRoom): unknown[] {
  return [
    r.matchId,
    r.round,
    r.stage,
    r.settings,
    [...r.seats.values()].sort(bySlot),
    r.mode,
    r.campaign,
    r.roster,
    r.held,
    r.world,
    r.history,
    r.firstRound,
    r.armoryKey,
    r.loadouts,
  ];
}
// Keep the wire order in one place alongside encodeRoom.
function roomFields(fields: readonly unknown[]) {
  const [
    matchId,
    round,
    stage,
    rawSettings,
    rawSeats,
    mode,
    campaign,
    rawRoster,
    rawHeld,
    rawWorld,
    rawHistory,
    firstRound,
    armoryKey,
    rawLoadouts,
  ] = fields;
  return {
    matchId,
    round,
    stage,
    rawSettings,
    rawSeats,
    mode,
    campaign,
    rawRoster,
    rawHeld,
    rawWorld,
    rawHistory,
    firstRound,
    armoryKey,
    rawLoadouts,
  };
}

function validReceipts(
  history: CyberfuseRoom["history"],
  { matchId, stage, round, firstRound }: RoomHeader,
  roster: Operative[],
) {
  const current = history.filter((h) => h.result.matchId === matchId);
  const completed = current.filter((h) => h.result.round !== undefined);
  if (
    stage !== "lobby" &&
    (completed.length !==
      (stage === "running" ? round - firstRound : round - firstRound + 1) ||
      completed.some(
        (h, index) =>
          h.result.round !== index + firstRound ||
          h.result.players.length !== roster.length ||
          h.result.players.some(
            (p) =>
              !roster.some(
                (entry) => entry.id === p.playerId && entry.slot === p.slot,
              ),
          ),
      ) ||
      current.filter((h) => h.result.round === undefined).length !==
        Number(stage === "over"))
  )
    return false;
  return true;
}

function decodeHistory(
  rawHistory: unknown,
  tick: number,
  room: RoomHeader,
  roster: Operative[],
) {
  const history = parseHistoryReceipts(
    rawHistory,
    tick,
    parseCyberfuseStats,
    playerKey,
    isBotId,
    128,
  );
  if (
    !history ||
    history.some(
      (h) =>
        h.result.players.length > CAPACITY ||
        h.result.players.some(
          (p) =>
            !validName(p.name) || p.slot >= CAPACITY || p.matchScoreUnits > 1e9,
        ),
    )
  )
    return;

  if (!validReceipts(history, room, roster)) return;
  return history;
}

function validOutcome(
  world: NonNullable<CyberfuseRoom["world"]>,
  { stage, mode, campaign, round }: RoomHeader,
) {
  if ((stage === "running") !== (world.outcome === "playing")) return false;
  if (mode !== "campaign") return true;
  const missions = CAMPAIGNS[campaign]!.missions.length;
  if (stage === "between")
    return world.outcome === "victory" && round < missions;
  return !(stage === "over" && world.outcome === "victory" && round < missions);
}

function matchesRoster(
  world: NonNullable<CyberfuseRoom["world"]>,
  roster: Operative[],
) {
  const actorSeats = world.actors
    .filter((a) => a.seat !== null)
    .map((a) => a.seat);
  return (
    actorSeats.length === roster.length &&
    roster.every((p) => actorSeats.includes(p.id))
  );
}

function decodeWorld(rawWorld: unknown, room: RoomHeader, roster: Operative[]) {
  const { stage, round, mode, campaign, matchId } = room;
  if (stage === "lobby") {
    if (round !== 0 || rawWorld !== null || roster.length) return;
    return null;
  }
  if (!roster.length || !round || !isMissionState(rawWorld)) return;
  const world = rawWorld;

  if (
    world.mode !== mode ||
    world.campaign !== campaign ||
    world.mission !== (mode === "campaign" ? round - 1 : campaign) ||
    world.seed !== seedFor(matchId, round) ||
    !matchesRoster(world, roster) ||
    !validOutcome(world, room)
  )
    return;
  return world;
}

function validEndStage(
  { mode, stage, matchId, round }: RoomHeader,
  history: CyberfuseRoom["history"],
  roster: Operative[],
) {
  if (mode === "dogfight" && (stage === "between" || stage === "over")) {
    const scores = standings({ history, matchId, roster });
    if (
      (stage === "over") !==
      (round === MAX_DOGFIGHT_ROUNDS ||
        scores.some((p) => p.wins >= DOGFIGHT_WIN_TARGET))
    )
      return false;
  }
  return true;
}

function validRound(
  round: unknown,
  firstRound: number,
  stage: unknown,
  mode: unknown,
): round is number {
  return (
    uint32(round) &&
    firstRound >= 1 &&
    (stage === "lobby" ? firstRound === 1 : firstRound <= round) &&
    (mode !== "dogfight" || firstRound === 1)
  );
}

function decodeHeader({
  matchId,
  round,
  stage,
  rawSettings,
  mode,
  campaign,
  firstRound,
}: ReturnType<typeof roomFields>): RoomHeader | undefined {
  const settings = parseSettings(rawSettings);
  if (
    !settings ||
    !validMatchId(matchId) ||
    !uint32(firstRound) ||
    !validRound(round, firstRound, stage, mode)
  )
    return;
  if (
    typeof stage !== "string" ||
    !["lobby", "running", "between", "over"].includes(stage) ||
    (mode !== "campaign" && mode !== "dogfight") ||
    !uint32(campaign) ||
    campaign >= (mode === "campaign" ? CAMPAIGNS.length : DOGFIGHTS.length)
  )
    return;
  const limit =
    mode === "campaign"
      ? CAMPAIGNS[campaign]!.missions.length
      : MAX_DOGFIGHT_ROUNDS;
  if (round > limit) return;
  return {
    matchId,
    round,
    stage: stage as Stage,
    settings,
    mode,
    campaign,
    firstRound,
  };
}

export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): CyberfuseRoom | undefined {
  if (fields.length !== 14 || !uint32(tick)) return;
  const raw = roomFields(fields);
  const header = decodeHeader(raw);
  if (!header) return;
  const { matchId, round, stage, settings, mode, campaign, firstRound } =
    header;
  const {
    rawSeats,
    rawRoster,
    rawHeld,
    rawWorld,
    rawHistory,
    armoryKey,
    rawLoadouts,
  } = raw;
  if (typeof armoryKey !== "string") return;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;
  const roster = decodeRoster(rawRoster);
  if (!roster) return;
  const players = { seats, roster };
  const loadouts = decodeLoadouts(rawLoadouts, armoryKey, header, players);
  if (!loadouts) return;
  const held = decodeHeld(rawHeld, players);
  if (!held) return;
  const history = decodeHistory(rawHistory, tick, header, roster);
  if (!history) return;
  const world = decodeWorld(rawWorld, header, roster);
  if (world === undefined || !validEndStage(header, history, roster)) return;
  if (stage !== "running" && Object.keys(held).length) return;
  return {
    tick,
    matchId,
    round,
    stage,
    settings,
    seats,
    mode,
    campaign,
    firstRound,
    armoryKey,
    loadouts,
    roster,
    held,
    world: world && structuredClone(world),
    history,
  };
}
export function hashRoom(room: CyberfuseRoom): string {
  return hashCheckpointJson([room.tick, ...encodeRoom(room)]);
}
