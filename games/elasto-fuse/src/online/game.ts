import {
  orderedSeats,
  applyManagementTick,
  defaultText,
  hasLogPosition,
  isManagementEntry,
  uint32,
  type LifecycleHooks,
  type ManagementEntry,
  type RollbackGame,
  type SeatRecord,
  type StreamEntries,
  entriesForGeneration,
} from "fuse-netcode";
import {
  CAPACITY,
  COUNTDOWN,
  FINISHED,
  INPUT_MASK,
  RACE_LIMIT,
  RIDER_AHEAD,
  SOLO_COUNTDOWN,
  STEPS_PER_TICK,
  advanceRider,
  createWorld,
  isInput,
  isLevel,
  ranking,
  settleRace,
  toView,
  type World,
  type WorldView,
} from "../engine/index.js";
import { BOT_PREFIX, GAME_ID, PLACE_POINTS, validName } from "../basics.js";
import {
  AVATAR,
  BOT_NAMES,
  isAvatar,
  playerKey,
  seatName,
  validMatchId,
} from "./names.js";

import { encode, decode, hash } from "./checkpoint.js";
import {
  INTERMISSION,
  MAX_ROUNDS,
  MAX_WATCHERS,
  levelsOf,
  order,
  parseSettings,
  type Entrant,
  type Room,
  type RoomStage,
  type Settings,
  type Standing,
} from "./match.js";

export { encode, decode, hash } from "./checkpoint.js";
export {
  DEFAULT_SETTINGS,
  INTERMISSION,
  MAX_ROUNDS,
  MAX_WATCHERS,
  levelsOf,
  order,
  parseSettings,
  type Decided,
  type Entrant,
  type Room,
  type RoomStage,
  type Settings,
  type Standing,
} from "./match.js";

/** Room wire compatibility is versioned separately from level-time physics. */
export const ROOM_RULES = "elasto-fuse-7";

export const PLAY = 0;
export const PROGRESSION = 1;
/**
 * A seat's held control bits for the match and race it names, from step `at` of the rider's own clock on. It also
 * says the rider has run every step before `at` with what it held until then, so a device logs one every tick while
 * it rides even when nothing changes. A new race keeps what is held.
 */
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: typeof PLAY,
  matchId: string,
  bits: number,
  at: number,
  round: number,
];
type ProgressionEntry = [
  seq: number,
  tick: number,
  kind: typeof PROGRESSION,
  level: number,
];
export type Entry = ManagementEntry<Settings> | PlayEntry | ProgressionEntry;

export interface SeatView {
  id: string;
  name: string;
  avatarId: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  away: boolean;
  watcher: boolean;
}
/** What the screen renders. Outcomes are read from here, never from events, so a rollback's correction shows. */
export interface View {
  unlockedLevel: number;
  /** The game clock: steps simulated, `STEPS_PER_TICK` per log tick. */
  tick: number;
  logTick: number;
  stage: RoomStage;
  matchId: string;
  /** The lobby's settings: what the next match races. */
  settings: Settings;
  /** The settings of the match being played. */
  play: Settings;
  seats: SeatView[];
  /** The match's riders in slot order, named as they started. */
  roster: Entrant[];
  /** The race being run, from 0, of `rounds`. */
  round: number;
  rounds: number;
  /** By roster slot. */
  standings: Standing[];
  /** Roster slots from the leader down. */
  order: number[];
  /** Between two races: steps until the next one; 0 otherwise. */
  pause: number;
  /** The winner's id once `stage` is "over", otherwise "". */
  winner: string;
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
  if (hasLogPosition(raw) && raw[2] === PROGRESSION)
    return raw.length === 4 && isLevel(raw[3]);
  return (
    hasLogPosition(raw) &&
    raw.length === 7 &&
    raw[2] === PLAY &&
    validMatchId(raw[3]) &&
    isInput(raw[4]) &&
    uint32(raw[5]) &&
    raw[5] <= RACE_LIMIT &&
    uint32(raw[6]) &&
    raw[6] < MAX_ROUNDS
  );
}

export function createRoom(matchId: string, settings: Settings): Room {
  return {
    tick: 0,
    simulationTick: 0,
    matchStartTick: 0,
    matchId,
    stage: "lobby",
    seats: new Map(),
    progress: {},
    settings: { ...settings },
    play: { ...settings },
    held: {},
    roster: [],
    round: 0,
    standings: [],
    pause: 0,
    decided: null,
    world: null,
  };
}

/** Seats in slot order, watchers excluded. */
export const riders = (room: Room): SeatRecord[] =>
  [...room.seats.values()]
    .filter((seat) => !seat.watcher)
    .sort((a, b) => a.slot - b.slot);

function unlockedLevel(room: Room): number {
  let unlocked = 0;
  for (const seat of room.seats.values()) {
    if (!seat.connected || seat.watcher || seat.bot) continue;
    const progress = room.progress[seat.id];
    if (progress && progress[0] === seat.generation)
      unlocked = Math.max(unlocked, progress[1]);
  }
  return unlocked;
}

function foldProgress(
  room: Room,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): void {
  for (const [id, progress] of Object.entries(room.progress)) {
    const seat = room.seats.get(id);
    if (seat?.generation !== progress[0] || seat.watcher || seat.bot)
      delete room.progress[id];
  }
  for (const seat of room.seats.values()) {
    const generation = seat.generation;
    if (!seat.connected || seat.watcher || seat.bot || generation === undefined)
      continue;
    for (const entry of entriesForGeneration(
      streams.get(seat.id),
      generation,
    )) {
      if (entry[1] !== tick || entry[2] !== PROGRESSION) continue;
      room.progress[seat.id] = [
        generation,
        Math.max(room.progress[seat.id]?.[1] ?? 0, entry[3]),
      ];
    }
  }
}

function resetMatch(room: Room, matchId: string): void {
  room.matchId = matchId;
  room.play = { ...room.settings };
  room.stage = "lobby";
  room.held = {};
  room.roster = [];
  room.round = 0;
  room.standings = [];
  room.pause = 0;
  room.decided = null;
  room.world = null;
}
const emptyStanding = (): Standing => ({
  points: 0,
  wins: 0,
  finishes: 0,
  deaths: 0,
  clock: 0,
});
/** The race for the room's current round: a rider alone gets a short countdown. */
function beginRace(room: Room): void {
  room.stage = "running";
  room.pause = 0;
  room.world = createWorld(
    room.roster.map((entrant) => entrant.id),
    levelsOf(room.play, room.matchId)[room.round]!,
    room.roster.length === 1 ? SOLO_COUNTDOWN : COUNTDOWN,
  );
}
/** Starts a match for the seats, in seat order, or leaves the room in its lobby when nobody is seated. */
function beginMatch(room: Room): void {
  const seated = riders(room);
  if (seated.length < 1) return;
  if (!room.seats.has("solo") && room.play.order === "consecutive")
    room.play.level = Math.min(room.play.level, unlockedLevel(room));
  room.matchStartTick = room.simulationTick;
  room.roster = seated.map((seat, index) => ({
    id: seat.id,
    name: seat.name,
    slot: index,
    bot: seat.bot,
  }));
  room.standings = room.roster.map(emptyStanding);
  room.round = 0;
  beginRace(room);
}

export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: AVATAR,
  start(room, matchId) {
    resetMatch(room, matchId);
    beginMatch(room);
  },
  rematch(room, matchId) {
    resetMatch(room, matchId);
    beginMatch(room);
  },
  lobby(room, matchId) {
    resetMatch(room, matchId);
  },
};

/** The seat's play entries for this tick and match, from the stream generation its controls follow. */
function playEntries(
  room: Room,
  seat: SeatRecord,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): PlayEntry[] {
  const stream = streams.get(seat.id);
  const entries = entriesForGeneration(stream, seat.generation);
  return entries
    .filter(
      (entry): entry is PlayEntry =>
        entry[1] === tick && entry[2] === PLAY && entry[3] === room.matchId,
    )
    .sort((a, b) => a[0] - b[0]);
}

export const MAX_STEPS_PER_TICK = STEPS_PER_TICK;
export const steps = (_room: Room): number => STEPS_PER_TICK;

/** Books a finished race into the standings, then rests before the next one or decides the match. */
function canAdvance(room: Room, world: World): boolean {
  const nextLevel = levelsOf(room.play, room.matchId)[room.round + 1];
  // A clear opens the next track for this tour. A room can also race onward
  // after a DNF when a connected rider already unlocked the next track.
  return (
    nextLevel !== undefined &&
    (room.play.order === "random" ||
      nextLevel <= unlockedLevel(room) ||
      world.riders.some((rider) => rider.status === FINISHED))
  );
}

function closeRace(room: Room, world: World, clock: number): void {
  let place = 0;
  for (const slot of ranking(world)) {
    const rider = world.riders[slot]!,
      standing = room.standings[slot]!;
    standing.deaths += rider.deaths;
    if (rider.status === FINISHED) {
      standing.points += PLACE_POINTS[place] ?? 0;
      standing.finishes++;
      standing.clock += rider.finish;
      if (place === 0) standing.wins++;
      place++;
    } else standing.clock += world.close;
  }
  if (canAdvance(room, world)) {
    room.stage = "between";
    room.pause = INTERMISSION;
    return;
  }
  endMatch(room, clock);
}

function endMatch(room: Room, clock: number): void {
  room.stage = "over";
  room.pause = 0;
  // The match is done with its controls: the next one starts with nothing held.
  room.held = {};
  room.decided = {
    clock,
    winner: room.roster[order(room.standings)[0]!]!.id,
    finishers: room.roster
      .filter((entrant) => {
        const seat = room.seats.get(entrant.id);
        return !entrant.bot && seat && (seat.connected || seat.away === true);
      })
      .map((entrant) => entrant.id)
      .sort(),
  };
}

type Streams = ReadonlyMap<string, StreamEntries<Entry>>;

function betweenRaces(
  room: Room,
  world: World,
  streams: Streams,
  tick: number,
) {
  // Controls let go (or taken up) between two races still count: the next race starts on what is held then.
  for (const rider of world.riders) {
    const seat = room.seats.get(rider.id);
    if (!seat || seat.bot || !seat.connected) continue;
    for (const entry of playEntries(room, seat, streams, tick)) {
      const bits = entry[4] & INPUT_MASK;
      if (bits) room.held[rider.id] = bits;
      else delete room.held[rider.id];
    }
  }
  room.pause -= STEPS_PER_TICK;
  if (room.pause <= 0) {
    if (canAdvance(room, world)) {
      room.round++;
      beginRace(room);
    } else endMatch(room, room.simulationTick + STEPS_PER_TICK);
  }
}

function foldRiders(room: Room, world: World, streams: Streams, tick: number) {
  const present = world.riders.map(() => false);
  for (const [slot, rider] of world.riders.entries()) {
    const seat = room.seats.get(rider.id);
    let held = room.held[rider.id] ?? 0;
    // A bot's seat rides nothing: its bike stays on the start and the race does not wait for it.
    if (seat && !seat.bot && seat.connected) {
      present[slot] = true;
      for (const entry of playEntries(room, seat, streams, tick)) {
        // A late word from the race before says nothing about this one.
        if (entry[6] !== room.round) continue;
        advanceRider(
          world,
          slot,
          Math.min(entry[5], world.step + RIDER_AHEAD),
          held,
        );
        held = entry[4] & INPUT_MASK;
      }
    } else held = 0;
    if (held) room.held[rider.id] = held;
    else delete room.held[rider.id];
  }
  return present;
}

function runningRace(room: Room, world: World, streams: Streams, tick: number) {
  // The race's own clock: the countdown, then the steps since the start. Nobody's bike runs on it.
  if (world.phase === "countdown") {
    world.go = Math.max(0, world.go - STEPS_PER_TICK);
    if (world.go === 0) world.phase = "racing";
  } else world.step += STEPS_PER_TICK;
  const present = foldRiders(room, world, streams, tick);
  settleRace(world, present);
  if (world.phase === "over")
    closeRace(room, world, room.simulationTick + STEPS_PER_TICK);
}

export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
): never[] {
  const tick = room.tick + 1;
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  foldProgress(room, streams, tick);
  const world = room.world;
  if (room.stage === "between" && world)
    betweenRaces(room, world, streams, tick);
  else if (room.stage === "running" && world)
    runningRace(room, world, streams, tick);
  room.tick = tick;
  room.simulationTick += STEPS_PER_TICK;
  return [];
}

export function view(room: Room): View {
  return {
    unlockedLevel: unlockedLevel(room),
    tick: room.simulationTick,
    logTick: room.tick,
    stage: room.stage,
    matchId: room.matchId,
    settings: { ...room.settings },
    play: { ...room.play },
    seats: orderedSeats(room.seats.values()).map((seat) => ({
      id: seat.id,
      name: seat.name,
      avatarId: seat.avatarId,
      slot: seat.slot,
      bot: seat.bot,
      connected: seat.connected,
      away: seat.away === true,
      watcher: seat.watcher === true,
    })),
    roster: room.roster.map((entrant) => ({ ...entrant })),
    round: room.round,
    rounds: room.stage === "over" ? room.round + 1 : room.play.count,
    standings: room.standings.map((standing) => ({ ...standing })),
    order: order(room.standings),
    pause: room.pause,
    winner: room.decided?.winner ?? "",
    world: room.world ? toView(room.world) : null,
  };
}

export type ElastoFuseGame = RollbackGame<Room, Entry, View, never, Settings>;

export const elastoFuseGame: ElastoFuseGame = {
  id: GAME_ID,
  rules: ROOM_RULES,
  isEntry,
  createRoom,
  createTicker: () => foldTick,
  // One race is one scope: the tour's next level is the next round.
  scope: (room) => ({ matchId: room.matchId, round: room.round }),
  clock: (room) => room.simulationTick,
  steps,
  maxSteps: MAX_STEPS_PER_TICK,
  view,
  hash,
  checkpoint: { leading: 6, encode, decode },
  // Slot then id: an order that depends only on the room, so a device that recovered it from a checkpoint names
  // members exactly as the devices that folded it.
  members: (room) => orderedSeats(room.seats.values()),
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
    soloSettings: (settings) => ({
      ...settings,
      display: false,
      count: 1,
    }),
    sharedScreen: (settings) => settings.display,
    botId(room, pending) {
      // Never an id the match remembers, so a new bot is not mistaken for a departed one in its result.
      let number = 1;
      const taken = (id: string) =>
        room.seats.has(id) ||
        pending.has(id) ||
        room.roster.some((entrant) => entrant.id === id);
      while (taken(`${BOT_PREFIX}${number}`)) number++;
      return `${BOT_PREFIX}${number}`;
    },
    botName: (slot) => BOT_NAMES[slot % BOT_NAMES.length]!,
    solo: { name: "You", bots: 0 },
  },
  text: {
    ...defaultText,
    solo: "Solo · time trial",
    needTwo: "Take a seat to start.",
  },
};
