import {
  hashCheckpointJson,
  uint32,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import {
  BRIEFING_TICKS,
  CAPACITY,
  MAX_WEEKS,
  TICKS_PER_SECOND,
  WEEK_SECONDS,
} from "./basics.js";
import {
  BRIEFING,
  HANDOFF,
  MAX_PARTICIPANTS,
  MAX_WATCHERS,
  WEEK,
  isAvatar,
  parseSettings,
  playerKey,
  seated,
  validMatchId,
  type FuseLaneRoom,
  type RosterEntry,
} from "./rules.js";
import { validName } from "./basics.js";
import { type Goals, type PlayerState } from "./state.js";
import {
  plain,
  int,
  bool,
  text,
  keys,
  list,
  type Fields,
  goals,
} from "./checkpoint-fields.js";
import { decodeShelf } from "./checkpoint-inventory.js";
import { decodeEconomy } from "./checkpoint-economy.js";
import { decodePlayer } from "./checkpoint-player.js";

/**
 * The room as snapshot fields, and back. `decode` checks every field and how the fields fit together and builds a
 * fresh room only once all of them pass: a corrupt or hostile snapshot yields `undefined`, never part of a room.
 */
const STAGES: readonly Stage[] = ["lobby", "running", "between", "over"];
export function encodeRoom(room: FuseLaneRoom): unknown[] {
  return [
    [room.matchId, room.stage, room.rng, room.weekTicks],
    seated(room)
      .concat([...room.seats.values()].filter((seat) => seat.watcher))
      .map((seat) => [
        seat.id,
        seat.name,
        seat.slot,
        seat.avatarId,
        seat.connected,
        seat.watcher === true ? "watcher" : seat.bot,
        seat.generation ?? null,
        seat.away === true,
      ]),
    { ...room.settings },
    {
      week: room.week,
      phase: room.phase,
      phaseStart: room.phaseStart,
      phaseEnd: room.phaseEnd,
      turns: room.turns,
      level: room.level,
      order: room.order,
      turn: room.turn,
      economy: room.economy,
      players: room.players,
      goals: room.goals,
      roster: room.roster,
      headlines: room.headlines,
      shelf: room.shelf,
      ranking: room.ranking,
      winners: room.winners,
    },
  ];
}

// ---- small validators ----------------------------------------------------------------------------------------

function validAvatar(role: unknown, slot: unknown, avatar: unknown): boolean {
  if (role === "watcher") return slot === -1 && avatar === "";
  return uint32(slot) && slot < CAPACITY && isAvatar(avatar);
}

function decodeSeat(raw: unknown): SeatRecord | undefined {
  if (!Array.isArray(raw) || raw.length !== 8) return;
  const [id, name, slot, avatarId, connected, role, generation, away] = raw;
  const watcher = role === "watcher";
  if (
    !playerKey(id) ||
    !validName(name) ||
    !validAvatar(role, slot, avatarId) ||
    !bool(connected) ||
    (!watcher && !bool(role)) ||
    (role === true ? generation !== null : !uint32(generation)) ||
    !bool(away)
  )
    return;
  return {
    id,
    name,
    slot,
    avatarId,
    connected,
    bot: role === true,
    ...(watcher ? { watcher } : {}),
    ...(generation === null ? {} : { generation }),
    ...(away ? { away } : {}),
  };
}

const GAME_KEYS = [
  "week",
  "phase",
  "phaseStart",
  "phaseEnd",
  "turns",
  "level",
  "order",
  "turn",
  "economy",
  "players",
  "goals",
  "roster",
  "headlines",
  "shelf",
  "ranking",
  "winners",
] as const;

function decodeHeader(header: unknown, rawSettings: unknown) {
  if (!Array.isArray(header) || header.length !== 4) return;
  const [matchId, stage, rng, weekTicks] = header;
  const settings = parseSettings(rawSettings);
  if (
    !validMatchId(matchId) ||
    !STAGES.includes(stage as Stage) ||
    stage === "between" ||
    !uint32(rng) ||
    !(WEEK_SECONDS as readonly number[]).some(
      (seconds) => seconds * TICKS_PER_SECOND === weekTicks,
    ) ||
    !settings
  )
    return;

  return {
    matchId,
    stage: stage as Stage,
    rng,
    weekTicks: weekTicks as number,
    settings,
  };
}
function decodeSeats(rawSeats: unknown) {
  if (!Array.isArray(rawSeats) || rawSeats.length > CAPACITY + MAX_WATCHERS)
    return;
  const seats = new Map<string, SeatRecord>(),
    slots = new Set<number>();
  let watchers = 0;
  for (const raw of rawSeats) {
    const seat = decodeSeat(raw);
    if (!seat || seats.has(seat.id)) return;
    if (seat.watcher) watchers++;
    else if (slots.has(seat.slot)) return;
    else slots.add(seat.slot);
    seats.set(seat.id, seat);
  }
  if (watchers > MAX_WATCHERS) return;

  return seats;
}
function decodeWeek(
  game: Fields,
  { stage, weekTicks }: Pick<FuseLaneRoom, "stage" | "weekTicks">,
  tick: number,
) {
  const { week, phase, phaseStart, phaseEnd } = game;
  const running = stage === "running";
  if (
    !int(week, 0, MAX_WEEKS + 2) ||
    (stage === "lobby") !== (week === 0) ||
    (phase !== WEEK && phase !== BRIEFING && phase !== HANDOFF) ||
    !int(phaseStart, 0, tick) ||
    !int(phaseEnd, 0, tick + Math.max(weekTicks as number, BRIEFING_TICKS)) ||
    (running && phaseEnd < phaseStart)
  )
    return;
  return { week, phase: phase as FuseLaneRoom["phase"], phaseStart, phaseEnd };
}

function decodeRoster(game: Fields) {
  if (!plain(game.roster) || Object.keys(game.roster).length > MAX_PARTICIPANTS)
    return;
  const roster: Record<string, RosterEntry> = {};
  for (const [id, entry] of Object.entries(game.roster)) {
    if (!playerKey(id) || !plain(entry) || !keys(entry, ["name", "slot"]))
      return;
    if (!validName(entry.name) || !int(entry.slot, 0, CAPACITY - 1)) return;
    roster[id] = { name: entry.name, slot: entry.slot };
  }
  return roster;
}
function decodePlayers(
  game: Fields,
  roster: FuseLaneRoom["roster"],
  tick: number,
) {
  if (
    !plain(game.players) ||
    Object.keys(game.players).length > MAX_PARTICIPANTS
  )
    return;
  const players: Record<string, PlayerState> = {};
  for (const [id, raw] of Object.entries(game.players)) {
    if (!playerKey(id) || !Object.hasOwn(roster, id)) return;
    const player = decodePlayer(raw, tick);
    if (!player) return;
    players[id] = player;
  }
  // One player per position.
  const held = Object.values(players)
    .map((player) => player.job)
    .filter((job) => job >= 0);
  if (new Set(held).size !== held.length) return;
  return players;
}
function decodeGoals(game: Fields) {
  if (!plain(game.goals) || Object.keys(game.goals).length > MAX_PARTICIPANTS)
    return;
  const picked: Record<string, Goals> = {};
  for (const [id, raw] of Object.entries(game.goals)) {
    const value = goals(raw);
    if (!playerKey(id) || !value) return;
    picked[id] = value;
  }
  return picked;
}

function decodeStandings(
  game: Fields,
  stage: Stage,
  ids: (raw: unknown) => string[] | undefined,
) {
  const shelf = decodeShelf(game.shelf);
  if (!shelf) return;
  const headlines = list(game.headlines, 8, text),
    ranking = ids(game.ranking),
    winners = ids(game.winners);
  if (
    !headlines ||
    !ranking ||
    !winners ||
    (stage === "over") !== ranking.length > 0 ||
    (stage === "over" && winners.length === 0) ||
    new Set(ranking).size !== ranking.length ||
    !winners.every((id) => ranking.includes(id))
  )
    return;
  return { headlines, shelf, ranking, winners };
}
function validTurn(
  { turn, turns }: Fields,
  order: string[],
  running: boolean,
  phase: number,
) {
  return !(
    (!turns && (order.length > 0 || turn !== -1)) ||
    (phase === HANDOFF && (!turns || turn === -1)) ||
    // A running hot-seat week always has someone's turn: -1 is only between weeks (the briefing) or before the start.
    (running && turns && phase === WEEK && turn === -1)
  );
}
function decodeOrder(
  game: Fields,
  stage: Stage,
  phase: number,
  ids: (raw: unknown) => string[] | undefined,
) {
  // A hot-seat week: each player once, and a turn inside it (or -1); only a turns match has one, and only it hands off.
  const order = ids(game.order),
    { turn, turns, level } = game;
  if (
    !order ||
    typeof turns !== "boolean" ||
    !int(level, 0, 2) ||
    new Set(order).size !== order.length ||
    !(Number.isSafeInteger(turn) && (turn as number) >= -1) ||
    (turn as number) >= Math.max(order.length, 1) ||
    !validTurn(game, order, stage === "running", phase)
  )
    return;
  return { turns, level, order, turn: turn as number };
}

function decodeParticipants(
  game: Fields,
  header: Pick<FuseLaneRoom, "stage">,
  tick: number,
  seats: FuseLaneRoom["seats"],
) {
  const roster = decodeRoster(game);
  if (!roster) return;
  const players = decodePlayers(game, roster, tick);
  if (!players) return;
  const running = header.stage === "running";
  if (
    running &&
    [...seats.values()].some((seat) => !seat.watcher && !players[seat.id])
  )
    return;

  const picked = decodeGoals(game);
  if (!picked) return;
  const ids = (raw: unknown) =>
    list(
      raw,
      MAX_PARTICIPANTS,
      (value): value is string =>
        typeof value === "string" && Object.hasOwn(players, value),
    );
  return { roster, players, picked, ids };
}

export function decodeRoom(
  fields: readonly unknown[],
  tick: number,
): FuseLaneRoom | undefined {
  if (fields.length !== 4 || !uint32(tick)) return;

  const [rawHeader, rawSeats, rawSettings, game] = fields;
  if (!plain(game) || !keys(game, GAME_KEYS)) return;
  const header = decodeHeader(rawHeader, rawSettings);
  if (!header) return;
  const seats = decodeSeats(rawSeats);
  if (!seats) return;
  const clock = decodeWeek(game, header, tick);
  if (!clock) return;
  const economy = decodeEconomy(game.economy);
  if (!economy) return;
  const participants = decodeParticipants(game, header, tick, seats);
  if (!participants) return;
  const { ids, players, roster, picked } = participants;
  const standings = decodeStandings(game, header.stage, ids);
  if (!standings) return;
  const order = decodeOrder(game, header.stage, clock.phase, ids);
  if (!order) return;
  const { matchId, stage, settings, weekTicks, rng } = header;
  return {
    tick,
    matchId,
    stage,
    seats,
    settings,
    weekTicks,
    rng,
    ...clock,
    ...order,
    economy,
    players,
    goals: picked,
    roster,
    ...standings,
  };
}
/** Canonical JSON (sorted keys, seats in slot then id order), then FNV-1a in two lanes: 16 hex characters. */
export function hashRoom(room: FuseLaneRoom): string {
  const seats = [...room.seats.values()].sort(
    (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return hashCheckpointJson({ ...room, seats });
}
export { decodeEconomy } from "./checkpoint-economy.js";
export { decodePlayer } from "./checkpoint-player.js";
