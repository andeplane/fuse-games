import * as names from "./names.js";
import {
  uint32,
  type SeatRecord,
  type Stage,
  createSeatListDecoder,
} from "fuse-netcode";
import { isMapId, type Round } from "../engine/index.js";
import { MAX_COUNT, MAX_GAMES } from "./basics.js";
import { VICTORIES, decodeWorld, encodeWorld } from "./world.js";
import {
  type GameRecord,
  type Room,
  STEPS_PER_TICK,
  CAPACITY,
  MAX_WATCHERS,
  OUTRO_TICKS,
  BETWEEN_TICKS,
  HELD_BITS,
  parseSettings,
  countdownTicks,
  roundOptions,
  seated,
  mapFor,
} from "./room-rules.js";

const STAT_KEYS = ["games", "gameWins", "kills", "deaths", "berries"] as const;
const STAGES: readonly Stage[] = ["lobby", "running", "between", "over"];
/** An array of at most `max` items without holes (MessagePack makes none, but `decode` can be handed a value from anywhere). */
const list = (raw: unknown, max: number): raw is unknown[] =>
  Array.isArray(raw) &&
  raw.length <= max &&
  Object.keys(raw).length === raw.length;
/** `[key, value]` pairs with distinct keys, at most `max` of them. */
function pairs(raw: unknown, max: number): [string, unknown][] | undefined {
  if (!list(raw, max)) return;
  const out: [string, unknown][] = [];
  for (const pair of raw) {
    if (!list(pair, 2) || pair.length !== 2 || !names.playerKey(pair[0]))
      return;
    if (out.some(([id]) => id === pair[0])) return;
    out.push([pair[0], pair[1]]);
  }
  return out;
}
// prettier-ignore
const SEAT_KEYS = new Set(["id", "name", "slot", "avatarId", "connected", "bot", "watcher", "generation", "away"]);

/**
 * The room as checkpoint fields: `[matchId, round, stage, settings, play]` before the netcode's streams and hash, then
 * `[seats, results, startAt, held, asks, roster, stats, world]`. The score, the set's winner and the victory-screen
 * and pause ticks are not sent: `decode` derives them from the results and the round.
 */
export function encode(room: Room): unknown[] {
  return [
    room.matchId,
    room.round,
    room.stage,
    { ...room.settings },
    { ...room.play },
    [...room.seats.values()].map((seat) => ({ ...seat })),
    // prettier-ignore
    room.results.map((r) => [r.round, r.mapId, r.team, r.kind, r.steps, r.tick, [...r.crew], [...r.present]]),
    room.startAt,
    Object.entries(room.held),
    Object.entries(room.asks),
    Object.entries(room.roster).map(([id, { name, slot }]) => [
      id,
      [name, slot],
    ]),
    Object.entries(room.stats).map(([id, stats]) => [
      id,
      STAT_KEYS.map((key) => stats[key]),
    ]),
    room.world && encodeWorld(room.world),
  ];
}

function validSeat(watcher: unknown, slot: unknown, avatarId: unknown) {
  if (watcher === true) return slot === -1 && avatarId === "";
  return (
    watcher === undefined &&
    uint32(slot) &&
    slot < CAPACITY &&
    names.isAvatar(avatarId)
  );
}
function seatFields(raw: unknown): raw is Record<string, unknown> {
  return (
    raw !== null &&
    typeof raw === "object" &&
    !Array.isArray(raw) &&
    Object.keys(raw).every((key) => SEAT_KEYS.has(key))
  );
}

function decodeSeat(raw: unknown): SeatRecord | undefined {
  if (!seatFields(raw)) return;
  const {
    id,
    name,
    slot,
    avatarId,
    connected,
    bot,
    watcher,
    generation,
    away,
  } = raw;
  if (
    !names.playerKey(id) ||
    !names.validName(name) ||
    typeof connected !== "boolean" ||
    bot !== false ||
    !validSeat(watcher, slot, avatarId) ||
    (away !== undefined && away !== true) ||
    (away === true && connected) ||
    !uint32(generation)
  )
    return;
  return {
    id,
    name,
    slot: slot as number,
    avatarId: avatarId as string,
    connected,
    bot,
    ...(watcher ? { watcher: true } : {}),
    generation,
    ...(away ? { away: true } : {}),
  };
}

const decodeSeats = createSeatListDecoder({
  capacity: CAPACITY,
  maxWatchers: MAX_WATCHERS,
  decodeSeat,
});

function recordMembers(crew: unknown, present: unknown) {
  if (!list(crew, CAPACITY) || crew.length !== CAPACITY) return;
  const sat = crew.filter((id): id is string => names.playerKey(id));
  if (crew.some((id) => id !== "" && !names.playerKey(id))) return;
  if (new Set(sat).size !== sat.length) return;
  if (!list(present, CAPACITY)) return;
  const here = present.filter((id): id is string => sat.includes(id as string));
  // Sorted and strictly rising, so no member is named twice.
  if (here.length !== present.length) return;
  if (here.some((id, i) => i > 0 && here[i - 1]! >= id)) return;
  return { crew: crew as string[], present: here };
}

function decodeRecord(raw: unknown, round: number): GameRecord | undefined {
  if (!list(raw, 8) || raw.length !== 8) return;
  const [number, mapId, team, kind, steps, tick, crew, present] = raw;
  const how = VICTORIES.find((known) => known === kind);
  if (number !== round || !isMapId(mapId) || !how) return;
  if ((team !== 0 && team !== 1) || !uint32(steps) || !uint32(tick)) return;
  const members = recordMembers(crew, present);
  if (!members) return;
  return { round, mapId, team, kind: how, steps, tick, ...members };
}

function decodeResults(
  rawResults: unknown[],
  { matchId, tick, play }: Pick<Room, "matchId" | "tick" | "play">,
) {
  // Game by game from the first; the score is counted from them. A decided set plays no further game, so only the
  // latest result may reach the games a set takes.
  const results: GameRecord[] = [],
    score = [0, 0],
    crewed = new Set<string>();
  for (const [i, raw] of rawResults.entries()) {
    const record = decodeRecord(raw, i + 1);
    if (!record || record.mapId !== mapFor(play, matchId, i + 1)) return;
    if (record.tick > tick || record.tick <= (results.at(-1)?.tick ?? 0))
      return;
    if (score[0]! >= play.wins || score[1]! >= play.wins) return;
    score[record.team]!++;
    results.push(record);
    for (const id of record.crew) if (id) crewed.add(id);
  }
  return { results, score, crewed };
}

function decodeRoster(raw: unknown, crewed: Set<string>) {
  const rosterPairs = pairs(raw, MAX_GAMES * CAPACITY);
  if (!rosterPairs) return;
  // The roster is exactly the members the records name.
  const roster: Room["roster"] = {};
  for (const [id, raw] of rosterPairs) {
    if (!crewed.has(id) || !list(raw, 2) || raw.length !== 2) return;
    const [name, slot] = raw;
    if (!names.validName(name) || !uint32(slot) || slot >= CAPACITY) return;
    roster[id] = { name, slot };
  }
  if (rosterPairs.length !== crewed.size) return;
  return roster;
}

function decodeStats(
  raw: unknown,
  { crewed, results }: { crewed: Set<string>; results: GameRecord[] },
) {
  const statPairs = pairs(raw, (MAX_GAMES + 1) * CAPACITY);
  if (!statPairs) return;
  const stats: Room["stats"] = {};
  for (const [id, raw] of statPairs) {
    if (!list(raw, STAT_KEYS.length) || raw.length !== STAT_KEYS.length) return;
    if (!raw.every((count) => uint32(count) && count <= MAX_COUNT)) return;
    const [games, gameWins, kills, deaths, berries] = raw as number[];
    if (games! > results.length || gameWins! > games!) return;
    // prettier-ignore
    stats[id] = { games: games!, gameWins: gameWins!, kills: kills!, deaths: deaths!, berries: berries! };
  }
  if ([...crewed].some((id) => !stats[id]?.games)) return;
  return stats;
}

function decodeHeld(raw: unknown) {
  const heldPairs = pairs(raw, CAPACITY);
  if (!heldPairs) return;
  const held: Record<string, number> = {};
  for (const [id, bits] of heldPairs) {
    if (!uint32(bits) || !bits || bits > HELD_BITS) return;
    held[id] = bits;
  }
  return held;
}

function decodeAsks(raw: unknown, seats: Room["seats"], stage: Stage) {
  const askPairs = pairs(raw, CAPACITY);
  if (!askPairs) return;
  // A wish is a seated member's, for a slot another member holds, and never outlives the lobby or a pause.
  const crew = seated({ seats }),
    asks: Record<string, number> = {};
  for (const [id, slot] of askPairs) {
    const asker = seats.get(id);
    if (!asker || asker.watcher || stage === "running") return;
    if (!uint32(slot) || slot >= CAPACITY || !crew[slot] || crew[slot] === id)
      return;
    asks[id] = slot;
  }
  return asks;
}

function decodeHeader(fields: readonly unknown[]) {
  const [matchId, round, rawStage, rawSettings, rawPlay, , , startAt] = fields;
  const settings = parseSettings(rawSettings),
    play = parseSettings(rawPlay),
    stage = STAGES.find((known) => known === rawStage);
  if (
    !names.validMatchId(matchId) ||
    !uint32(round) ||
    !stage ||
    !settings ||
    !play ||
    round > 2 * play.wins - 1 ||
    !uint32(startAt)
  )
    return;
  return { matchId, round, stage, settings, play, startAt };
}

function finishedGame(room: Room, world: Round) {
  const { results, round, score, stage, play, tick } = room;
  const last = results.at(-1);
  // Between games and after the set: the latest record is the world's, and the set goes on, or is won.
  const won = Math.max(score[0]!, score[1]!) >= play.wins;
  if (
    !world.winner ||
    world.step === 0 ||
    results.length !== round ||
    !last ||
    last.team !== world.winner.team ||
    last.kind !== world.winner.kind ||
    last.steps !== world.step ||
    last.tick !== room.endAt ||
    won !== (stage === "over")
  )
    return;
  if (stage === "between") {
    room.resumeAt = room.endAt + BETWEEN_TICKS;
    if (tick >= room.resumeAt) return;
  }
  return room;
}

function runningRoom(room: Room, world: Round, decidedAt: number) {
  const { tick, startAt, results, round, play } = room;
  const stepped = Math.max(0, tick - startAt + 1) * STEPS_PER_TICK;
  return results.length === round - 1 &&
    startAt <= tick + countdownTicks(round, play.quick) &&
    (world.winner
      ? world.step > 0 && decidedAt <= tick && room.endAt > tick
      : world.step === stepped)
    ? room
    : undefined;
}

function restoreWorld(room: Room, rawWorld: unknown) {
  const { round, startAt, stage, held, matchId, play } = room;
  if (stage === "lobby")
    return round === 0 &&
      startAt === 0 &&
      rawWorld === null &&
      !Object.keys(held).length
      ? room
      : undefined;
  if (round === 0) return;
  const world = decodeWorld(rawWorld, roundOptions(play, matchId, round));
  if (!world) return;
  room.world = world;
  // A game folds three steps a log tick from `startAt` until one decides it; its victory screen ends `OUTRO_TICKS`
  // after the tick of the deciding step, and the pause between games follows it.
  const decidedAt = startAt + Math.ceil(world.step / STEPS_PER_TICK) - 1;
  if (world.winner) room.endAt = decidedAt + OUTRO_TICKS;
  if (stage === "running") return runningRoom(room, world, decidedAt);
  return finishedGame(room, world);
}

/**
 * The room `encode` wrote at log tick `tick`, or undefined: every field checked, and the parts against each other —
 * the stage against the round, the results and the world, the world's seed, map and level against the set, and its
 * step count against the countdown and the victory screen. Never a partial room, and never a throw.
 */
export function decode(
  fields: readonly unknown[],
  tick: number,
): Room | undefined {
  if (fields.length !== 13 || !uint32(tick)) return;
  const header = decodeHeader(fields);
  if (!header) return;
  const { matchId, round, stage, settings, play, startAt } = header;
  const [
    ,
    ,
    ,
    ,
    ,
    rawSeats,
    rawResults,
    ,
    rawHeld,
    rawAsks,
    rawRoster,
    rawStats,
    rawWorld,
  ] = fields;
  if (!list(rawSeats, CAPACITY + MAX_WATCHERS) || !list(rawResults, round))
    return;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;
  const history = decodeResults(rawResults, { ...header, tick });
  if (!history) return;
  const { results, score, crewed } = history;
  const roster = decodeRoster(rawRoster, crewed);
  if (!roster) return;
  const stats = decodeStats(rawStats, history);
  if (!stats) return;
  const held = decodeHeld(rawHeld);
  if (!held) return;
  const asks = decodeAsks(rawAsks, seats, stage);
  if (!asks) return;
  const last = results.at(-1),
    winner = stage === "over" && last ? last.team : -1;
  return restoreWorld(
    {
      tick,
      matchId,
      round,
      stage,
      seats,
      settings,
      play,
      score,
      results,
      winner,
      startAt,
      endAt: 0,
      resumeAt: 0,
      held,
      asks,
      roster,
      stats,
      world: null,
      events: [],
    },
    rawWorld,
  );
}
