import {
  applyManagementTick,
  foldHeldInput,
  defaultText,
  hasLogPosition,
  isManagementEntry,
  uint32,
  type LifecycleHooks,
  type ManagedRoom,
  type ManagementEntry,
  type RollbackGame,
  type SeatRecord,
  type Stage,
  type StreamEntries,
} from "fuse-netcode";
import {
  CAPACITY,
  INPUT_MASK,
  RULES,
  STEPS_PER_TICK,
  botInput,
  createWorld,
  isInput,
  parseSettings,
  places,
  roundDone,
  seedOf,
  stepWorld,
  toView,
  type Settings,
  type World,
  type WorldView,
} from "../engine/index.js";
import {
  AVATAR,
  BOT_NAMES,
  BOT_PREFIX,
  isAvatar,
  playerKey,
  seatName,
  validMatchId,
  validName,
} from "./names.js";
import { currentHistoryReceipts, retainPastMatches } from "./history.js";
import type { HistoryReceipt } from "fuse-ui/results-history";

import { decode, encode, hash } from "./checkpoint.js";
import {
  BETWEEN_TICKS,
  MAX_WATCHERS,
  decided,
  leaders,
  totals,
  type Placing,
  type RoundResult,
} from "./standings.js";
export { decode, encode, hash };
export {
  BETWEEN_TICKS,
  MAX_WATCHERS,
  leaders,
  totals,
  type Placing,
  type RoundResult,
};
export { EMPTY_ROUNDS, maxRounds } from "./standings.js";

/**
 * Fuse Freight behind the netcode's `RollbackGame`. The room keeps the seats, the match (round wins and round
 * results) and the current round's world; one log tick folds the management entries, each seat's held steering and
 * the bots' answers, then runs `STEPS_PER_TICK` simulation steps.
 */
export const PLAY = 0;
/** A seat's held steering bits from this tick on, for the match and round it names. */
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: typeof PLAY,
  matchId: string,
  round: number,
  bits: number,
];
export type Entry = ManagementEntry<Settings> | PlayEntry;

export interface Room extends ManagedRoom<Settings> {
  tick: number;
  matchId: string;
  round: number;
  stage: Stage;
  /** The settings the current match plays with, fixed at its start. */
  play: Settings;
  /** Round wins this match, by member id. */
  wins: Record<string, number>;
  results: RoundResult[];
  pastMatches: HistoryReceipt[][];
  /** The match's winners once `stage` is "over": more than one when they finish level. */
  winners: string[];
  /** The log tick the next round starts at, while `between`. */
  resumeAt: number;
  /** Each train's held bits, from the latest entry its seat logged this round. */
  held: Record<string, number>;
  world: World | null;
}

export interface SeatView {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  away: boolean;
  watcher: boolean;
}
/** What the screen renders. Outcomes are read from here, never from events, so a rollback's correction shows. */
export interface View {
  /** The game clock: simulation steps. */
  tick: number;
  logTick: number;
  stage: Stage;
  matchId: string;
  round: number;
  settings: Settings;
  play: Settings;
  seats: SeatView[];
  wins: Record<string, number>;
  winsNeeded: number;
  /** Wagons delivered over the match's finished rounds, by id. */
  totals: Record<string, number>;
  results: RoundResult[];
  pastMatches: HistoryReceipt[][];
  winners: string[];
  /** Log ticks until the next round, between rounds. */
  resumeIn: number;
  world: WorldView | null;
}

const payloads = {
  name: validName,
  avatar: isAvatar,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  memberKey: playerKey,
  matchKey: validMatchId,
  capacity: CAPACITY,
};
export function isEntry(raw: unknown): raw is Entry {
  if (isManagementEntry(raw, payloads)) return true;
  return (
    hasLogPosition(raw) &&
    raw.length === 6 &&
    raw[2] === PLAY &&
    validMatchId(raw[3]) &&
    uint32(raw[4]) &&
    isInput(raw[5])
  );
}

export function createRoom(matchId: string, settings: Settings): Room {
  return {
    tick: 0,
    matchId,
    round: 0,
    stage: "lobby",
    seats: new Map(),
    settings: { ...settings },
    play: { ...settings },
    wins: {},
    results: [],
    pastMatches: [],
    winners: [],
    resumeAt: 0,
    held: {},
    world: null,
  };
}

/** Seats in slot order, watchers excluded. */
export const riders = (room: Room): SeatRecord[] =>
  [...room.seats.values()]
    .filter((seat) => !seat.watcher)
    .sort((a, b) => a.slot - b.slot);
/** Who drives a new round: every seat that is here, stepped away or a bot. */
const entrants = (room: Room) =>
  riders(room).filter((seat) => seat.connected || seat.away || seat.bot);

function startRound(room: Room): void {
  const seats = entrants(room);
  // Nobody left to drive (every rider went, watchers stayed): back to an empty lobby, wins and all cleared.
  if (!seats.length) {
    resetMatch(room, room.matchId);
    room.stage = "lobby";
    return;
  }
  room.round++;
  room.stage = "running";
  room.held = {};
  room.world = createWorld(
    seedOf(`${room.matchId}:${room.round}`),
    seats.map((seat) => ({ id: seat.id, slot: seat.slot })),
    room.play,
  );
}
function resetMatch(room: Room, matchId: string): void {
  if (room.results.length)
    room.pastMatches =
      retainPastMatches(
        room.pastMatches,
        currentHistoryReceipts(room),
        room.tick,
      ) ?? room.pastMatches;
  room.matchId = matchId;
  room.play = { ...room.settings };
  room.round = 0;
  room.wins = {};
  room.results = [];
  room.winners = [];
  room.resumeAt = 0;
  room.held = {};
  room.world = null;
}

export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: AVATAR,
  start(room, matchId) {
    if (!entrants(room).length) return;
    resetMatch(room, matchId);
    startRound(room);
  },
  rematch(room, matchId) {
    resetMatch(room, matchId);
    startRound(room);
  },
  lobby(room, matchId) {
    resetMatch(room, matchId);
    room.stage = "lobby";
  },
};

function placings(room: Room, world: World): Placing[] {
  const ranks = places(world.trains.map((t) => t.score));
  return world.trains
    .map((train, index) => {
      const seat = room.seats.get(train.id);
      return {
        id: train.id,
        name: seat?.name ?? "Driver",
        slot: train.slot,
        bot: seat?.bot ?? false,
        score: train.score,
        place: ranks[index]!,
        stolen: train.stolen,
        stranded: train.cargo.length,
      };
    })
    .sort((a, b) => a.place - b.place || a.slot - b.slot);
}

function endRound(room: Room, tick: number): void {
  const world = room.world!;
  const placed = placings(room, world);
  const top = placed[0]?.score ?? 0;
  const winners =
    top > 0 ? placed.filter((p) => p.score === top).map((p) => p.id) : [];
  for (const id of winners) room.wins[id] = (room.wins[id] ?? 0) + 1;
  room.results.push({
    round: room.round,
    tick,
    finishers: placed
      .filter((p) => {
        const seat = room.seats.get(p.id);
        return seat && !seat.bot && !seat.watcher;
      })
      .map((p) => p.id)
      .sort(),
    winners,
    placings: placed,
  });
  if (decided(room.wins, room.results, room.play)) {
    room.stage = "over";
    room.winners = leaders(room.wins, room.results);
  } else {
    room.stage = "between";
    room.resumeAt = tick + BETWEEN_TICKS;
  }
}

/**
 * One log tick: management first; then, in a round, every train's steering (a seat's latest entry this tick, a tap
 * shorter than a tick still steering the tick's first step; a bot's answer to the world as it stands) and three
 * steps; then the round's end, or the start of the next.
 */
export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
): never[] {
  const tick = room.tick + 1;
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  const world = room.world;
  if (room.stage === "running" && world) {
    const input = foldHeldInput(room, streams, tick, (entry) =>
      entry[2] === PLAY && entry[3] === room.matchId && entry[4] === room.round
        ? entry[5] & INPUT_MASK
        : undefined,
    );
    const held = new Map<string, number>(),
      first = new Map<string, number>();
    for (const train of world.trains) {
      const [bits, tapped] = input(train.id, () => botInput(world, train));
      held.set(train.id, bits);
      // A tap that came and went within the tick still steers its first step. What is held at the tick's end wins
      // over anything tapped before it (LEFT then RIGHT in one tick steers right), as a player's last press would.
      first.set(train.id, bits || tapped);
    }
    for (let step = 0; step < STEPS_PER_TICK; step++)
      stepWorld(world, step === 0 ? first : held);
    if (roundDone(world)) endRound(room, tick);
  } else if (room.stage === "between" && tick >= room.resumeAt)
    startRound(room);
  room.tick = tick;
  return [];
}

// ---- checkpoint ----
export function view(room: Room): View {
  return {
    tick: room.tick * STEPS_PER_TICK,
    logTick: room.tick,
    stage: room.stage,
    matchId: room.matchId,
    round: room.round,
    settings: { ...room.settings },
    play: { ...room.play },
    seats: [...room.seats.values()]
      .sort((a, b) => a.slot - b.slot || (a.id < b.id ? -1 : 1))
      .map((seat) => ({
        id: seat.id,
        name: seat.name,
        slot: seat.slot,
        bot: seat.bot,
        connected: seat.connected,
        away: seat.away === true,
        watcher: seat.watcher === true,
      })),
    wins: { ...room.wins },
    winsNeeded: room.play.wins,
    totals: totals(room.results),
    results: room.results.map((result) => ({
      ...result,
      finishers: [...result.finishers],
      winners: [...result.winners],
      placings: result.placings.map((p) => ({ ...p })),
    })),
    pastMatches: structuredClone(room.pastMatches),
    winners: [...room.winners],
    resumeIn:
      room.stage === "between" ? Math.max(0, room.resumeAt - room.tick) : 0,
    world: room.world ? toView(room.world) : null,
  };
}

export const freightGame: RollbackGame<Room, Entry, View, never, Settings> = {
  id: "fuse-freight",
  rules: `${RULES}-history-1`,
  isEntry,
  createRoom,
  createTicker: () => foldTick,
  scope: (room) => ({ matchId: room.matchId, round: room.round }),
  clock: (room) => room.tick * STEPS_PER_TICK,
  steps: () => STEPS_PER_TICK,
  maxSteps: STEPS_PER_TICK,
  view,
  hash,
  checkpoint: { leading: 5, encode, decode },
  members: (room) =>
    [...room.seats.values()].sort(
      (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    ),
  seat: (room, id) => room.seats.get(id),
  stage: (room) => room.stage,
  settings: (room) => room.settings,
  matchSettings: (room) => room.play,
  seating: {
    capacity: CAPACITY,
    minPlayers: 1,
    maxWatchers: MAX_WATCHERS,
    seatName,
    isAvatar,
    defaultAvatar: AVATAR,
    parseSettings,
    soloSettings: (settings) => ({ ...settings, display: false }),
    sharedScreen: (settings) => settings.display,
    botId(room, pending) {
      let number = 1;
      const taken = (id: string) =>
        room.seats.has(id) ||
        pending.has(id) ||
        room.results.some((r) => r.placings.some((p) => p.id === id));
      while (taken(`${BOT_PREFIX}${number}`)) number++;
      return `${BOT_PREFIX}${number}`;
    },
    botName: (slot) => BOT_NAMES[slot % BOT_NAMES.length]!,
    solo: { name: "Driver", bots: 3 },
  },
  text: {
    ...defaultText,
    needTwo: "At least one driver must be seated to start the trains.",
  },
};
