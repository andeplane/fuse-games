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
  MIN_PLAYERS,
  RULES,
  createRound,
  step,
  view as roundView,
  type RoundState,
  type RoundView,
  type TickEvent,
} from "../engine/index.js";
import type { PlayerResult } from "fuse-platform";
import { currentHistoryReceipts, retainPastMatches } from "./history.js";
import {
  type Settings,
  parseSettings,
  type Entry,
  STEPS_PER_TICK,
  CAPACITY,
  MAX_WATCHERS,
  COUNTDOWN_TICKS,
  OUTRO_TICKS,
  BETWEEN_TICKS,
  type Room,
  isEntry,
  createRoom,
  entrant,
  roundSeed,
  PRESS,
  verdict,
  type MatchFormat,
} from "./room-model.js";
import { inputs } from "./room-input.js";
import { encode, decode } from "./room-checkpoint.js";
import * as names from "./names.js";

export {
  type Settings,
  MAX_WINS,
  DEFAULT_SETTINGS,
  parseSettings,
  PLAY,
  type PlayEntry,
  type PressEntry,
  type Entry,
  STEPS_PER_TICK,
  CAPACITY,
  MAX_WATCHERS,
  COUNTDOWN_TICKS,
  OUTRO_TICKS,
  BETWEEN_TICKS,
  type RoundRecord,
  type Room,
  maxRounds,
  isEntry,
  createRoom,
  entrant,
  roundSeed,
  PRESS,
} from "./room-model.js";
export { aheadOf, tickInputs, TICKS_AHEAD, type Ahead } from "./room-input.js";
export { encode, decode } from "./room-checkpoint.js";

/** Who flies a new round, in slot order. */
const entrants = (room: Room) =>
  orderedSeats(room.seats.values()).filter(entrant);

function startRound(room: Room): void {
  const seats = entrants(room);
  // Fewer than two gunships left (riders went, watchers stayed): back to the lobby, crowns and all cleared.
  if (seats.length < MIN_PLAYERS) return resetMatch(room, room.matchId);
  room.round++;
  room.stage = "running";
  room.held = {};
  room.ships = seats.map((seat) => seat.id);
  room.roster = seats.map(({ id, name, slot, bot }) => ({
    id,
    name,
    slot,
    bot,
  }));
  room.startAt = room.tick + 1 + COUNTDOWN_TICKS;
  room.endAt = room.resumeAt = 0;
  // The engine plays the bot seats inside `step`, their memory in the round state (so hashed and rolled back with it).
  room.world = createRound({
    seed: roundSeed(room.matchId, room.round),
    playerCount: seats.length,
    bots: seats.flatMap((seat, id) =>
      seat.bot ? [{ id, difficulty: room.play.difficulty }] : [],
    ),
  });
}
/** A new match in the lobby: everything but the seats, the settings and the clock starts afresh. */
function resetMatch(room: Room, matchId: string): void {
  const { tick, seats, settings } = room;
  const pastMatches = room.results.length
    ? (retainPastMatches(
        room.pastMatches,
        currentHistoryReceipts(room),
        room.tick,
      ) ?? room.pastMatches)
    : room.pastMatches;
  Object.assign(room, {
    ...createRoom(matchId, settings),
    tick,
    seats,
    pastMatches,
  });
}

export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: names.AVATAR,
  start(room, matchId) {
    if (entrants(room).length < MIN_PLAYERS) return;
    resetMatch(room, matchId);
    startRound(room);
  },
  rematch(room, matchId) {
    resetMatch(room, matchId);
    startRound(room);
  },
  lobby: resetMatch,
};

function endRound(room: Room, tick: number, format: MatchFormat): void {
  const result = room.world!.result!,
    { wins, results } = room;
  const winner = result.winner === null ? "" : room.ships[result.winner]!;
  if (winner) wins[winner] = (wins[winner] ?? 0) + 1;
  const finishers = room.roster
    .filter(
      (p) => !p.bot && room.seats.has(p.id) && !room.seats.get(p.id)?.watcher,
    )
    .map((p) => p.id)
    .sort();
  const players: PlayerResult[] = room.roster.map((p) => ({
    playerId: p.id,
    name: p.name,
    slot: p.slot,
    roundsPlayed: 1,
    roundWins: Number(p.id === winner),
    matchScoreUnits: Number(p.id === winner),
    matchPlacement: !winner || p.id === winner ? 1 : 2,
    earlyExits: Number(!p.bot && !finishers.includes(p.id)),
  }));
  results.push({
    round: room.round,
    tick,
    players,
    finishers,
    winner,
    reason: result.reason,
  });
  const decided = verdict(room, format);
  if (decided !== undefined) {
    room.stage = "over";
    room.winner = decided;
  } else {
    room.stage = "between";
    room.resumeAt = tick + BETWEEN_TICKS;
  }
}

/**
 * One log tick: management first; then, in a round past its countdown, three engine steps on the seats' controls,
 * and once the round is decided its aftermath, then the scoreboard; between rounds, the start of the next. Returns
 * the steps' events.
 */
export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  format: MatchFormat = "match",
): TickEvent[] {
  const tick = room.tick + 1;
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  const world = room.world,
    events: TickEvent[] = [];
  if (room.stage === "running" && world) {
    const held = inputs(room, streams, tick);
    if (tick >= room.startAt) {
      for (const bits of held) events.push(...step(world, bits));
      if (world.result && !room.endAt) room.endAt = tick + OUTRO_TICKS;
      else if (room.endAt && tick >= room.endAt) endRound(room, tick, format);
    }
  } else if (room.stage === "between" && tick >= room.resumeAt)
    startRound(room);
  room.tick = tick;
  return structuredClone(events); // a `round-over` event shares the round's `result`
}

/**
 * The desync hash: the whole room, so whatever the engine adds to the round state later (bot memory) is covered. The
 * round's own `events` are the latest step's output, rebuilt by the next one, not state, so they alone are left out
 * (an undefined field counts as absent); a field named `events` anywhere else is hashed like any other.
 */
export const hash = (room: Room): string =>
  hashPlain({
    ...room,
    world: room.world && { ...room.world, events: undefined },
  });

const checkpoint = { leading: 5, encode, decode };

/** What the screen renders: a copy of the room (a kept frame must not change under the next fold), seats in order. */
export interface View extends Omit<Room, "tick" | "seats" | "world"> {
  /** The game clock: engine steps. */
  tick: number;
  logTick: number;
  seats: SeatRecord[];
  world: RoundView | null;
}
type Terrain = RoundState["terrain"];
/** Each live grid's latest copy: carving (the one change a round's grid sees) bumps `version`, and a rollback restores
 * another grid, so frames share one copy (about 200 KB) until a carve instead of copying it every frame. */
const terrainCopies = new WeakMap<Terrain, Terrain>();
function terrainCopy(grid: Terrain): Terrain {
  let copy = terrainCopies.get(grid);
  if (copy?.version !== grid.version)
    terrainCopies.set(grid, (copy = structuredClone(grid)));
  return copy;
}
function roundCopy(world: RoundState): RoundView {
  const { terrain, ...round } = world;
  return roundView({
    ...structuredClone(round),
    terrain: terrainCopy(terrain),
  });
}
export function view(room: Room): View {
  const { tick, seats, world, ...rest } = room;
  return {
    ...structuredClone(rest),
    tick: tick * STEPS_PER_TICK,
    logTick: tick,
    seats: structuredClone(orderedSeats(seats.values())),
    world: world && roundCopy(world),
  };
}

export const bombersGame: RollbackGame<Room, Entry, View, TickEvent, Settings> =
  {
    id: "fuse-bombers",
    rules: RULES,
    isEntry,
    ordinal: (entry) => (entry[2] === PRESS ? entry[5] : undefined),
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
      minPlayers: MIN_PLAYERS,
      maxWatchers: MAX_WATCHERS,
      seatName: names.seatName,
      isAvatar: names.isAvatar,
      defaultAvatar: names.AVATAR,
      parseSettings,
      soloSettings: (settings) => ({ ...settings, display: false }),
      sharedScreen: (settings) => settings.display,
      botId(room, pending) {
        // Never an id the match still remembers: a new bot must not inherit a departed one's crowns.
        let n = 1;
        const id = () => `${names.BOT_PREFIX}${n}`;
        while (
          room.seats.has(id()) ||
          pending.has(id()) ||
          Object.hasOwn(room.wins, id()) ||
          room.ships.includes(id())
        )
          n++;
        return id();
      },
      botName: (slot) => names.BOT_NAMES[slot % names.BOT_NAMES.length]!,
      solo: { name: "Pilot", bots: 3 },
    },
    text: defaultText,
  };

/** A Cup room owns precisely one round, including a draw. Keep the first
 * world's exact decision tick available for late confirmation and recovery. */
export const cupBombersGame: typeof bombersGame = {
  ...bombersGame,
  rules: `${RULES}-cup-1`,
  createTicker: () => (room, creator, streams) =>
    foldTick(room, creator, streams, "cup"),
  checkpoint: {
    ...checkpoint,
    decode: (fields, tick) => decode(fields, tick, "cup"),
  },
};
