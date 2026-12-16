import {
  seatPlayerName as seatName,
  validPlayerName as validName,
} from "fuse-platform/player-name";
import {
  orderedSeats,
  applyManagementTick,
  defaultText,
  type LifecycleHooks,
  type ManagedRoom,
  type RollbackGame,
  type SeatRecord,
  type Stage,
  type StreamEntries,
  entriesForGeneration,
} from "fuse-netcode";
import {
  COMMANDS_PER_SEAT,
  NO_WINNER,
  RULES,
  STEPS_PER_TICK,
  botCommands,
  pickHeroes,
  createWorld,
  seedOf,
  step,
  viewOf,
  type CombatEvent,
  type Command,
  type Difficulty,
  type GameMap,
  type World,
  type WorldView,
} from "../engine/index.js";
import { mapById, resolveMap } from "./maps.js";
import { frontDecision, type FrontDecision, frontResults } from "./result.js";
import type { HistoryReceipt } from "fuse-platform/history-api";
import {
  AVATAR,
  CAPACITY,
  COUNTDOWN_TICKS,
  MAX_WATCHERS,
  BOT_PREFIX,
  BOT_NAMES,
  DEFAULT_SETTINGS,
  LAST,
  command,
  isEntry,
  parseSettings,
  isAvatar,
  type Settings,
  type ControlEntry,
  type Entry,
} from "./entries.js";
import { encode, decode, hash } from "./checkpoint.js";

export { seatName, validName };
export {
  MOVE,
  STEER,
  CAST,
  ATTACK,
  ATTACK_MOVE,
  BUY,
  SELL,
  USE_ITEM,
  CAPACITY,
  MAX_WATCHERS,
  COUNTDOWN_TICKS,
  AVATAR,
  BOT_PREFIX,
  BOT_NAMES,
  validMatchId,
  DEFAULT_SETTINGS,
  parseSettings,
  command,
  isEntry,
  type Settings,
  type ControlEntry,
  type Entry,
} from "./entries.js";
export { encode, decode, hash };
/**
 * Fuse Front behind the netcode's `RollbackGame`. The room keeps the seats, the match and its world. Seats are slots
 * 0–5 and a slot's team is `slot % 2`; a match plays slots 0 to 2·size − 1, and a slot nobody connected sits in is
 * played by `botCommands` at the slot's difficulty, folded in the ticker. So a friend who joins mid-match takes the
 * lowest free slot and with it a bot's hero and army, and a rider who drops hands theirs back to a bot.
 */
export interface Room extends ManagedRoom<Settings> {
  tick: number;
  matchId: string;
  stage: Stage;
  /** The settings the current match plays with, fixed at its start. */
  play: Settings;
  /** The log tick the match's first step runs on; 0 in the lobby. */
  startAt: number;
  world: World | null;
  decided: FrontDecision | null;
  history: HistoryReceipt[];
}

export function createRoom(matchId: string, settings: Settings): Room {
  const valid = parseSettings(settings) ?? DEFAULT_SETTINGS;
  return {
    tick: 0,
    matchId,
    stage: "lobby",
    seats: new Map(),
    settings: structuredClone(valid),
    play: structuredClone(valid),
    startAt: 0,
    world: null,
    decided: null,
    history: [],
  };
}

const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Who sits in `slot`: a rider's or an added bot's seat record, or nobody. */
const sitter = (room: Room, slot: number) =>
  [...room.seats.values()].find((s) => !s.watcher && s.slot === slot);
/** Whether `slot`'s hero and army follow a connected rider (else a bot plays it). */
export const ridden = (room: Room, slot: number) => {
  const seat = sitter(room, slot);
  return seat !== undefined && !seat.bot && seat.connected;
};

function resetMatch(room: Room, matchId: string): void {
  const { tick, seats, settings, history } = room;
  Object.assign(room, {
    ...createRoom(matchId, settings),
    tick,
    seats,
    history,
  });
}
/** The map the room's match plays: `play.map`, fixed at its start (the size's default before one). */
export const mapOf = (room: Pick<Room, "play">): GameMap =>
  mapById(room.play.map ?? resolveMap(null, room.play.size));

/**
 * A new match: `size` riders a team, grown to fit the highest seated slot, on the chosen map (or the size's default
 * when it has too few forts), on a world seeded by the match id.
 */
function startMatch(room: Room, matchId: string): void {
  resetMatch(room, matchId);
  const highest = Math.max(
    -1,
    ...[...room.seats.values()].filter((s) => !s.watcher).map((s) => s.slot),
  );
  const size = Math.max(room.play.size, Math.ceil((highest + 1) / 2));
  const slots = Array.from({ length: 2 * size }, (_, slot) => slot);
  const picks = Object.fromEntries(slots.map((s) => [s, room.play.heroes[s]!]));
  room.play.map = resolveMap(room.play.map, size);
  room.world = createWorld(
    mapById(room.play.map),
    slots,
    seedOf(matchId),
    pickHeroes(slots, picks),
  );
  // An added AI seat only reserved its slot: the bot fill plays it from here, so a friend can take it mid-match.
  for (const seat of [...room.seats.values()])
    if (seat.bot) room.seats.delete(seat.id);
  room.stage = "running";
  room.startAt = room.tick + 1 + COUNTDOWN_TICKS;
}

export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: AVATAR,
  start: startMatch,
  rematch: startMatch,
  lobby: resetMatch,
};

/**
 * The tick's commands, slot by slot: a ridden slot's control entries for this tick and match (from the stream
 * generation its seat follows, in seq order, at most `COMMANDS_PER_SEAT`), else its bot's.
 */
function commands(
  room: Room,
  world: World,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  tick: number,
): Command[] {
  const out: Command[] = [];
  const map = mapOf(room);
  for (const { seat: slot } of world.players) {
    if (!ridden(room, slot)) {
      out.push(...botCommands(map, world, slot, room.play.bots[slot]!));
      continue;
    }
    const seat = sitter(room, slot)!,
      stream = streams.get(seat.id);
    const entries = entriesForGeneration(stream, seat.generation);
    const mine = entries
      .filter(
        (e): e is ControlEntry =>
          e[2] <= LAST && e[1] === tick && e[3] === room.matchId,
      )
      .sort((a, b) => a[0] - b[0])
      .slice(0, COMMANDS_PER_SEAT);
    out.push(...mine.map((entry) => command(entry, slot)));
  }
  return out;
}

/** An engine event and the world step it happened on: presentation dedupes by it across rollback re-runs. */
export interface FrontEvent {
  step: number;
  event: CombatEvent;
}

/**
 * One log tick: management first; then, once the countdown is over, `STEPS_PER_TICK` engine steps with the tick's
 * commands on the first. A decided match goes on stepping (the engine only moves its clock), so the world's step
 * always says how many log ticks it has folded.
 */
export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
): FrontEvent[] {
  const tick = room.tick + 1;
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  const out: FrontEvent[] = [];
  if (room.world && tick >= room.startAt) {
    const first =
      room.stage === "running" ? commands(room, room.world, streams, tick) : [];
    let world = room.world;
    const map = mapOf(room);
    const events: CombatEvent[] = [];
    for (let index = 0; index < STEPS_PER_TICK; index++) {
      world = step(map, world, index === 0 ? first : []);
      events.push(...world.events);
      for (const event of world.events) out.push({ step: world.step, event });
    }
    room.world = { ...world, events };
    if (world.winner !== NO_WINNER) {
      if (!room.decided) {
        room.decided = frontDecision(world, room.seats.values(), tick);
        room.history.push(...frontResults(room.matchId, room.decided));
        room.history = room.history.slice(-64);
      }
      room.stage = "over";
    }
  }
  room.tick = tick;
  return structuredClone(out);
}

// ---- view ----
/** What the screen renders: copies, so a kept frame never changes under the next fold. `tick` is the game clock. */
export interface View {
  tick: number;
  logTick: number;
  matchId: string;
  stage: Stage;
  settings: Settings;
  play: Settings;
  startAt: number;
  seats: SeatRecord[];
  /** The slots in play a bot drives this tick, at their difficulty. */
  bots: { slot: number; difficulty: Difficulty }[];
  /** `NO_WINNER`, the winning team, or `DRAW`. */
  winner: number;
  world: WorldView | null;
  decided: FrontDecision | null;
  history: HistoryReceipt[];
}
export function view(room: Room): View {
  const { world } = room;
  return {
    tick: room.tick * STEPS_PER_TICK,
    logTick: room.tick,
    matchId: room.matchId,
    stage: room.stage,
    settings: structuredClone(room.settings),
    play: structuredClone(room.play),
    startAt: room.startAt,
    seats: structuredClone(orderedSeats(room.seats.values())),
    bots: (world?.players ?? [])
      .filter((p) => !ridden(room, p.seat))
      .map((p) => ({ slot: p.seat, difficulty: room.play.bots[p.seat]! })),
    winner: world?.winner ?? NO_WINNER,
    world: world && viewOf(mapOf(room), world),
    decided: room.decided && structuredClone(room.decided),
    history: structuredClone(room.history),
  };
}

export const frontGame: RollbackGame<Room, Entry, View, FrontEvent, Settings> =
  {
    id: "fuse-front",
    rules: `${RULES}-history1`,
    isEntry,
    createRoom,
    createTicker: () => foldTick,
    scope: (room) => ({
      matchId: room.matchId,
      round: room.stage === "lobby" ? 0 : 1,
    }),
    clock: (room) => room.tick * STEPS_PER_TICK,
    steps: () => STEPS_PER_TICK,
    maxSteps: STEPS_PER_TICK,
    view,
    hash,
    checkpoint: { leading: 4, encode, decode },
    members: (room) => orderedSeats(room.seats.values()),
    seat: (room, id) => room.seats.get(id),
    stage: (room) => room.stage,
    settings: (room) => room.settings,
    matchSettings: (room) => room.play,
    seating: {
      capacity: CAPACITY,
      capacityFor: (room) => 2 * room.settings.size,
      // Bots fill every empty slot, so one rider can start a match.
      minPlayers: 1,
      maxWatchers: MAX_WATCHERS,
      seatName,
      isAvatar,
      defaultAvatar: AVATAR,
      parseSettings,
      soloSettings: (settings) => ({ ...settings, display: false }),
      sharedScreen: (settings) => settings.display,
      botId(room, pending) {
        let n = 1;
        while (
          room.seats.has(`${BOT_PREFIX}${n}`) ||
          pending.has(`${BOT_PREFIX}${n}`)
        )
          n++;
        return `${BOT_PREFIX}${n}`;
      },
      botName: (slot) => BOT_NAMES[slot % BOT_NAMES.length]!,
      solo: { name: "Commander", bots: 0 },
    },
    text: defaultText,
  };
