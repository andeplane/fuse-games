import {
  checkpointEntries,
  applyManagementTick,
  defaultText,
  type LifecycleHooks,
  type RollbackGame,
  type StreamEntries,
} from "fuse-netcode";
import {
  CAPACITY,
  OUTER_MS,
  RULES,
  validLoadout,
  createWorld,
  parseSettings,
  seedOf,
  toView,
  type Settings,
} from "../engine/index.js";
import { AVATAR, BOT_NAMES, BOT_PREFIX, isAvatar, seatName } from "./names.js";
import { defaultLoadout as nativeDefaultLoadout } from "../engine/classic/match.js";
import {
  LOG_TICK_MS,
  MAX_WATCHERS,
  riders,
  createRoom,
  isEntry,
  type Room,
  type Entry,
  type View,
} from "./room-model.js";
import {
  advanceMatch,
  lobbyLoadouts,
  releaseReplacedSeats,
} from "./room-input.js";
import { encode, decode, hash } from "./room-checkpoint.js";

export * from "./room-model.js";
export { encode, decode, hash } from "./room-checkpoint.js";

const entrants = (room: Room) =>
  riders(room).filter((seat) => seat.connected || seat.away || seat.bot);

function resetMatch(room: Room, matchId: string): void {
  room.matchId = matchId;
  room.round = 0;
  room.stage = "lobby";
  room.play = { ...room.settings };
  room.held = {};
  room.pendingPressed = {};
  room.winner = "";
  room.world = null;
  reconcileLoadouts(room);
}
function start(room: Room, matchId: string): void {
  const seats = entrants(room);
  if (!seats.length) return;
  resetMatch(room, matchId);
  room.round = 1;
  room.stage = "running";
  room.world = createWorld(
    seedOf(matchId),
    seats.map((seat) => {
      const chosen = seat.bot ? undefined : room.loadouts[seat.id];
      const loadout =
        chosen && validLoadout(chosen, room.play)
          ? chosen
          : nativeDefaultLoadout(room.play);
      return { id: seat.id, slot: seat.slot, loadout, bot: seat.bot };
    }),
    room.play,
  );
  for (const worm of room.world.worms) {
    const loadout = worm.slots.map((slot) => slot.weaponId);
    if (!validLoadout(loadout, room.play))
      throw new Error("Native bot selected a forbidden arsenal");
    room.loadouts[worm.id] = loadout;
  }
}
export const lifecycle: LifecycleHooks<Room, Settings> = {
  stage: (room) => room.stage,
  maxWatchers: MAX_WATCHERS,
  parseSettings,
  botAvatar: AVATAR,
  start,
  rematch: start,
  lobby(room, matchId) {
    resetMatch(room, matchId);
  },
};

function reconcileLoadouts(room: Room): void {
  const settings = room.stage === "lobby" ? room.settings : room.play;
  for (const [id, weapons] of Object.entries(room.loadouts)) {
    const seat = room.seats.get(id);
    if (!seat || seat.watcher || !validLoadout(weapons, settings))
      delete room.loadouts[id];
  }
}
/** Input admission follows the native outer frame rather than batching five frames. */
export const stepsPerTick = (): number => LOG_TICK_MS / OUTER_MS;
export const MAX_STEPS_PER_TICK = LOG_TICK_MS / OUTER_MS;
export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
): never[] {
  const tick = room.tick + 1;
  const count = stepsPerTick();
  const generations = new Map(
    [...room.seats.values()].map((seat) => [seat.id, seat.generation]),
  );

  const frame = { room, tick, streams };
  lobbyLoadouts(frame);
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  releaseReplacedSeats(room, generations);
  reconcileLoadouts(room);
  if (room.stage === "running" && room.world)
    advanceMatch(frame, room.world, count);
  room.tick = tick;
  room.simulationTick += count;
  return [];
}

export function view(room: Room): View {
  return {
    tick: room.simulationTick,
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
        avatarId: seat.avatarId,
        slot: seat.slot,
        bot: seat.bot,
        connected: seat.connected,
        away: seat.away === true,
        watcher: seat.watcher === true,
      })),
    loadouts: Object.fromEntries(
      checkpointEntries(room.loadouts).map(([id, loadout]) => [
        id,
        [...loadout],
      ]),
    ),
    winner: room.winner,
    world: room.world ? toView(room.world) : null,
  };
}
export const fuseroGame: RollbackGame<Room, Entry, View, never, Settings> = {
  id: "fusero",
  rules: `${RULES}-room-3`,
  tickMs: LOG_TICK_MS,
  isEntry,
  createRoom,
  createTicker: () => foldTick,
  scope: (room) => ({ matchId: room.matchId, round: room.round }),
  clock: (room) => room.simulationTick,
  steps: stepsPerTick,
  maxSteps: MAX_STEPS_PER_TICK,
  view,
  hash,
  checkpoint: { leading: 5, encode, decode },
  members: (room) =>
    [...room.seats.values()].sort(
      (a, b) => a.slot - b.slot || (a.id < b.id ? -1 : 1),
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
      while (
        room.seats.has(`${BOT_PREFIX}${number}`) ||
        pending.has(`${BOT_PREFIX}${number}`)
      )
        number++;
      return `${BOT_PREFIX}${number}`;
    },
    botName: (slot) => BOT_NAMES[slot % BOT_NAMES.length]!,
    solo: { name: "You", bots: 3 },
  },
  text: {
    ...defaultText,
    needTwo: "At least one worm must be seated to start.",
  },
};
