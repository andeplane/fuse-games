import * as names from "./names.js";
import { encode, decode } from "./checkpoint.js";
import { applySeats, inputs } from "./room-input.js";
export { tickInputs, type Ahead, TICKS_AHEAD, aheadOf } from "./room-input.js";
export { encode, decode } from "./checkpoint.js";
export * from "./room-rules.js";
import {
  orderedSeats,
  applyManagementTick,
  defaultText,
  hashPlain,
  type LifecycleHooks,
  type RollbackGame,
  type SeatRecord,
  type StreamEntries,
} from "fuse-netcode";
import {
  RULES,
  createRound,
  teamOf,
  viewOf,
  stepRound,
  type GameEvent,
  type RoundView,
} from "../engine/index.js";
import { MAX_COUNT } from "./basics.js";
import {
  type Settings,
  type Entry,
  type Stats,
  type Room,
  DEFAULT_SETTINGS,
  PRESS,
  ATTACK,
  STEPS_PER_TICK,
  CAPACITY,
  MAX_WATCHERS,
  OUTRO_TICKS,
  BETWEEN_TICKS,
  parseSettings,
  isEntry,
  countdownTicks,
  roundOptions,
  noStats,
  seated,
  pilots,
} from "./room-rules.js";

/**
 * Killer Fuse behind the netcode's `RollbackGame`. The room keeps the seats, the set (games won per team and each
 * game's record) and the current game; one log tick of 50 ms folds the management entries, the seat choices and each
 * seated player's controls, then runs `STEPS_PER_TICK` 60 Hz engine steps.
 *
 * Only people hold seats. A slot nobody sits in, or whose player is away or disconnected, is played by the engine's
 * bot for as long as that lasts: the fold sets the round's `humans` from the seats before every tick's steps, so a
 * player who joins, drops or returns takes or hands over their unit on that tick, on every replica alike.
 */
export function createRoom(matchId: string, settings: Settings): Room {
  // Only what `parseSettings` takes: a stray or out-of-range field would make every checkpoint of the room refused.
  const { botLevel, map, wins, display, passive, lesson, quick } = settings,
    valid =
      parseSettings({ botLevel, map, wins, display, passive, lesson, quick }) ??
      DEFAULT_SETTINGS;
  return {
    tick: 0,
    matchId,
    round: 0,
    stage: "lobby",
    seats: new Map(),
    settings: { ...valid },
    play: { ...valid },
    score: [0, 0],
    results: [],
    winner: -1,
    startAt: 0,
    endAt: 0,
    resumeAt: 0,
    held: {},
    asks: {},
    roster: {},
    stats: {},
    world: null,
    events: [],
  };
}

function startGame(room: Room): void {
  room.round++;
  room.stage = "running";
  room.held = {};
  room.asks = {};
  room.startAt = room.tick + 1 + countdownTicks(room.round, room.play.quick);
  room.endAt = room.resumeAt = 0;
  room.world = createRound({
    ...roundOptions(room.play, room.matchId, room.round),
    humans: pilots(room).map((id) => id !== ""),
  });
}
/** A new set in the lobby: everything but the seats, the settings and the clock starts afresh. */
function resetMatch(room: Room, matchId: string): void {
  const { tick, seats, settings } = room;
  Object.assign(room, { ...createRoom(matchId, settings), tick, seats });
}
function startMatch(room: Room, matchId: string): void {
  // A set needs somebody to play it; a room of watchers stays in the lobby.
  if (!seated(room).some((id) => id !== "")) return;
  resetMatch(room, matchId);
  startGame(room);
}

export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: names.AVATAR,
  start: startMatch,
  rematch: startMatch,
  lobby: resetMatch,
};

const statsOf = (room: Room, id: string | undefined): Stats | undefined =>
  id ? (room.stats[id] ??= noStats()) : undefined;
/** Credits one step's kills, deaths and berries to whoever pilots the slots they name. */
function tally(
  room: Room,
  crew: readonly string[],
  events: readonly GameEvent[],
): void {
  const bump = (slot: number, key: "kills" | "deaths" | "berries") => {
    const stats = statsOf(room, crew[slot]);
    if (stats && stats[key] < MAX_COUNT) stats[key]++;
  };
  for (const event of events)
    // A Queen's death is a `kill` too; `queenKill` only adds the eggs left.
    if (event.type === "kill") {
      bump(event.killer, "kills");
      bump(event.victim, "deaths");
    } else if (event.type === "berryDeposit") bump(event.slot, "berries");
    // A loose berry fills either hive; only one in the sender's own hive is to the sender's credit.
    else if (event.type === "berryKickIn" && teamOf(event.slot) === event.team)
      bump(event.slot, "berries");
}

function endGame(room: Room, tick: number): void {
  const world = room.world!,
    { team, kind } = world.winner!,
    crew = seated(room);
  room.score[team]!++;
  crew.forEach((id, slot) => {
    const stats = statsOf(room, id);
    if (!stats) return;
    room.roster[id] = { name: room.seats.get(id)!.name, slot };
    stats.games++;
    if (teamOf(slot) === team) stats.gameWins++;
  });
  room.results.push({
    round: room.round,
    mapId: world.mapId,
    team,
    kind,
    steps: world.step,
    tick,
    crew,
    present: pilots(room)
      .filter((id) => id !== "")
      .sort(),
  });
  if (room.score[team]! >= room.play.wins) {
    room.stage = "over";
    room.winner = team;
  } else {
    room.stage = "between";
    room.resumeAt = tick + BETWEEN_TICKS;
  }
}

/**
 * One log tick: management and seat choices first; then, in a game past its countdown, three engine steps on the
 * pilots' controls until one decides it, the victory screen, and the record; between games, the start of the next.
 * Returns the steps' events.
 */
export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
): GameEvent[] {
  const tick = room.tick + 1;
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  applySeats(room, streams, tick);
  room.events = [];
  const world = room.world;
  if (room.stage === "running" && world) {
    const crew = pilots(room);
    world.humans = crew.map((id) => id !== "");
    const steps = inputs(room, crew, streams, tick);
    if (room.endAt) {
      if (tick >= room.endAt) endGame(room, tick);
    } else if (tick >= room.startAt) {
      for (const step of steps) {
        stepRound(world, step);
        tally(room, crew, world.events);
        room.events.push(...world.events);
      }
      if (world.winner) room.endAt = tick + OUTRO_TICKS;
    }
  } else if (room.stage === "between" && tick >= room.resumeAt) startGame(room);
  room.tick = tick;
  return structuredClone(room.events);
}

/**
 * The desync hash: the whole room, so whatever the engine adds to the round state later is covered. The room's and the
 * round's `events` are the latest tick's output, rebuilt by the next one, not state, so they alone are left out (an
 * undefined field counts as absent).
 */
export const hash = (room: Room): string =>
  hashPlain({
    ...room,
    events: undefined,
    world: room.world && { ...room.world, events: undefined },
  });

const checkpoint = { leading: 5, encode, decode };

/** What the screen renders: a copy of the room (a kept frame must not change under the next fold), seats in order. */
export interface View extends Omit<
  Room,
  "tick" | "seats" | "world" | "events"
> {
  /** The game clock: engine steps. */
  tick: number;
  logTick: number;
  seats: SeatRecord[];
  /** Who plays each slot right now, "" where the bot does. */
  crew: string[];
  /**
   * The current game. Its `events` are everything the latest log tick's three steps did, in order, so a screen that
   * draws one frame per log tick misses none.
   */
  world: RoundView | null;
}
export function view(room: Room): View {
  const { tick, seats, world, events, ...rest } = room;
  return {
    ...structuredClone(rest),
    tick: tick * STEPS_PER_TICK,
    logTick: tick,
    seats: structuredClone(orderedSeats(seats.values())),
    crew: pilots(room),
    world: world && {
      ...viewOf(world),
      winner: world.winner && { ...world.winner },
      events: structuredClone(events),
    },
  };
}

export const killerFuseGame: RollbackGame<
  Room,
  Entry,
  View,
  GameEvent,
  Settings
> = {
  id: "killer-fuse",
  rules: RULES,
  isEntry,
  ordinal: (entry) =>
    entry[2] === PRESS || entry[2] === ATTACK ? entry[5] : undefined,
  createRoom,
  createTicker: () => foldTick,
  scope: (room) => ({ matchId: room.matchId, round: room.round }),
  clock: (room) => room.tick * STEPS_PER_TICK,
  steps: () => STEPS_PER_TICK,
  maxSteps: STEPS_PER_TICK,
  view,
  hash,
  checkpoint,
  members: (room) => orderedSeats(room.seats.values()),
  seat: (room, id) => room.seats.get(id),
  stage: (room) => room.stage,
  settings: (room) => room.settings,
  matchSettings: (room) => room.play,
  seating: {
    capacity: CAPACITY,
    // One person and five bots is a game.
    minPlayers: 1,
    maxWatchers: MAX_WATCHERS,
    seatName: names.seatName,
    isAvatar: names.isAvatar,
    defaultAvatar: names.AVATAR,
    parseSettings,
    soloSettings: (settings) => ({ ...settings, display: false }),
    sharedScreen: (settings) => settings.display,
    // No bot is ever seated (`isEntry` refuses the entry): these only satisfy the contract.
    botId: () => "bot:0",
    botName: names.botName,
    solo: { name: "Player", bots: 0 },
  },
  text: defaultText,
};
