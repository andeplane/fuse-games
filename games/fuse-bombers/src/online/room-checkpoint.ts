import { createSeatListDecoder, uint32, type Stage } from "fuse-netcode";
import { decodeRound, encodeRound } from "../engine/index.js";
import { readStandings } from "./room-standings.js";
import { parsePastMatches } from "./history.js";
import {
  parseSettings,
  STEPS_PER_TICK,
  CAPACITY,
  MAX_WATCHERS,
  COUNTDOWN_TICKS,
  OUTRO_TICKS,
  BETWEEN_TICKS,
  list,
  type Room,
  maxRounds,
  roundSeed,
  DIRECTIONS,
  verdict,
  type MatchFormat,
} from "./room-model.js";
import * as names from "./names.js";

// ---- checkpoint ----
const STAGES: readonly Stage[] = ["lobby", "running", "between", "over"];
/**
 * The room as checkpoint fields: `[matchId, round, stage, settings, play]` before the netcode's streams and hash, then
 * `[seats, results, startAt, ships, held, world]`, the world by `encodeRound`. The crowns, the match winner and the
 * aftermath and scoreboard ticks are not sent: `decode` derives them from the results and the round.
 */
export function encode(room: Room): unknown[] {
  return [
    room.matchId,
    room.round,
    room.stage,
    { ...room.settings },
    { ...room.play },
    [...room.seats.values()].map((seat) => ({ ...seat })),
    room.results.map((r) => [
      r.round,
      r.winner,
      r.reason,
      r.tick,
      r.players.map((p) => ({ ...p })),
      [...r.finishers],
    ]),
    room.startAt,
    [...room.ships],
    Object.entries(room.held),
    room.world && encodeRound(room.world),
    room.roster.map((p) => ({ ...p })),
    structuredClone(room.pastMatches),
  ];
}

const decodeSeats = createSeatListDecoder({
  capacity: CAPACITY,
  maxWatchers: MAX_WATCHERS,
  playerKey: names.playerKey,
  validName: names.validName,
  validAvatar: names.isAvatar,
});

function readSeatsAndShips(
  rawSeats: unknown,
  rawResults: unknown,
  round: number,
  ships: unknown,
  rawHeld: unknown,
) {
  if (
    !list(rawSeats, CAPACITY + MAX_WATCHERS) ||
    !list(rawResults, round) ||
    !list(ships, CAPACITY) ||
    !ships.every(names.playerKey) ||
    new Set(ships).size !== ships.length ||
    !list(rawHeld, ships.length)
  )
    return;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;

  return { seats, ships, rawHeld, rawResults };
}

function readHeader(
  fields: readonly unknown[],
  tick: number,
  format: MatchFormat,
) {
  if (fields.length !== 13 || !uint32(tick)) return;
  // prettier-ignore
  const [matchId, round, stage, rawSettings, rawPlay, rawSeats, rawResults, startAt, ships, rawHeld, rawWorld, rawRoster, rawPastMatches] = fields;
  const settings = parseSettings(rawSettings),
    play = parseSettings(rawPlay);
  const pastMatches = parsePastMatches(rawPastMatches, tick);
  if (!pastMatches) return;
  if (
    !names.validMatchId(matchId) ||
    !uint32(round) ||
    !STAGES.includes(stage as Stage) ||
    !settings ||
    !play ||
    round > maxRounds(play, format) ||
    !uint32(startAt)
  )
    return;
  const seatsAndShips = readSeatsAndShips(
    rawSeats,
    rawResults,
    round,
    ships,
    rawHeld,
  );
  if (!seatsAndShips) return;
  return {
    matchId,
    round,
    stage: stage as Stage,
    settings,
    play,
    pastMatches,
    startAt,
    ...seatsAndShips,
    rawWorld,
    rawRoster,
  };
}

type Header = NonNullable<ReturnType<typeof readHeader>>;

function readHeld({ rawHeld, ships }: Header) {
  // Only the round's gunships hold directions, and only while they hold some.
  const held: Record<string, number> = {};
  for (const pair of rawHeld) {
    if (!list(pair, 2) || pair.length !== 2) return;
    const [id, bits] = pair;
    if (typeof id !== "string" || !ships.includes(id)) return;
    if (Object.hasOwn(held, id) || !uint32(bits) || !bits) return;
    if (bits > DIRECTIONS) return;
    held[id] = bits;
  }
  return held;
}

function readRosterMember(raw: unknown, expected: string | undefined) {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).length !== 4
  )
    return;
  const { id, name, slot, bot } = raw as Record<string, unknown>;
  if (
    id !== expected ||
    !names.playerKey(id) ||
    !names.validName(name) ||
    !uint32(slot) ||
    slot >= CAPACITY ||
    typeof bot !== "boolean" ||
    bot !== id.startsWith(names.BOT_PREFIX)
  )
    return;

  return { id, name, slot, bot };
}
function readRoster({ rawRoster, ships }: Header) {
  if (!list(rawRoster, CAPACITY) || rawRoster.length !== ships.length) return;
  const roster: Room["roster"] = [];
  for (const [i, raw] of rawRoster.entries()) {
    const member = readRosterMember(raw, ships[i]);
    if (!member) return;
    roster.push(member);
  }
  if (new Set(roster.map((p) => p.slot)).size !== roster.length) return;
  return roster;
}

function worldMatches(
  room: Room,
  world: NonNullable<Room["world"]>,
  bots: ReadonlySet<number>,
): boolean {
  const { round, ships, tick, seats, play, startAt, endAt, matchId } = room;
  const running = room.stage === "running";
  const config = world.config;
  // A round folds three steps a log tick from `startAt` until its aftermath ends (or now, while it runs).
  const stepped = Math.max(0, (running ? tick : endAt) - startAt + 1);
  return !(
    round === 0 ||
    world.tick !== stepped * STEPS_PER_TICK ||
    config.seed !== roundSeed(matchId, round) ||
    config.playerCount !== ships.length ||
    config.bots!.some((b) => b.difficulty !== play.difficulty) ||
    ships.some((id, i) => seats.has(id) && seats.get(id)!.bot !== bots.has(i))
  );
}
function finishRound(
  room: Room,
  decided: string | undefined,
): Room | undefined {
  const { world, round, ships, tick, stage, endAt, results } = room;
  const result = world?.result;
  const last = results.at(-1);
  // Between rounds and after the match: the latest result is the world's, and the match goes on, or is won.
  const winner = !result || result.winner === null ? "" : ships[result.winner];
  if (
    !result ||
    results.length !== round ||
    !last ||
    last.winner !== winner ||
    last.reason !== result.reason ||
    endAt > tick ||
    (stage === "between"
      ? decided !== undefined || tick >= room.resumeAt
      : decided === undefined)
  )
    return;
  room.winner = decided ?? "";
  return room;
}
function validateRound(room: Room, format: MatchFormat): Room | undefined {
  const { world, round, tick, stage, startAt, endAt, results } = room;
  const running = stage === "running";
  const result = world?.result;
  const config = world?.config;
  if (!world || !config?.bots) return;
  // The round's seed is the match's; its bots play at the match's level, in the seats that are bots.
  const bots = new Set(config.bots.map((b) => b.id));
  const decided = running ? undefined : verdict(room, format);
  if (!worldMatches(room, world, bots)) return;
  // prettier-ignore
  if (running) // in its countdown, or in play until its aftermath ends
    return results.length === round - 1 && startAt <= tick + COUNTDOWN_TICKS && (!result || endAt > tick)
      ? room : undefined;
  return finishRound(room, decided);
}

/**
 * The room `encode` wrote at log tick `tick`, or undefined: every field checked, and the parts against each other —
 * the stage against the round, the results and the world, the world's seed, seats and bots against the match, and its
 * step count against the countdown and the aftermath. Never a partial room, and never a throw.
 */
export function decode(
  fields: readonly unknown[],
  tick: number,
  format: MatchFormat = "match",
): Room | undefined {
  const header = readHeader(fields, tick, format);
  if (!header) return;
  const {
    matchId,
    round,
    stage,
    seats,
    settings,
    play,
    startAt,
    ships,
    rawWorld,
    pastMatches,
  } = header;
  const score = readStandings(header, tick, format);
  if (!score) return;
  const { wins, results } = score;
  const held = readHeld(header);
  if (!held) return;
  const world = rawWorld === null ? null : decodeRound(rawWorld);
  if (world === undefined) return;
  const result = world?.result;
  // The aftermath ends `OUTRO_TICKS` after the log tick whose steps decided the round; the scoreboard follows it.
  const endAt = result
    ? startAt + Math.floor(result.tick / STEPS_PER_TICK) + OUTRO_TICKS
    : 0;
  const resumeAt = stage === "between" ? endAt + BETWEEN_TICKS : 0;

  const roster = readRoster(header);
  if (!roster) return;
  // prettier-ignore
  const room: Room = { tick, matchId, round, stage, seats, settings, play, wins, results, winner: "",
    startAt, endAt, resumeAt, ships: [...ships], roster, held, world, pastMatches };
  if (stage === "lobby")
    return round === 0 && startAt === 0 && !world && !ships.length
      ? room
      : undefined;

  return validateRound(room, format);
}
