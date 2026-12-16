import {
  orderedSeats,
  applyManagementTick,
  foldHeldInput,
  defaultText,
  type RollbackGame,
  type StreamEntries,
} from "fuse-netcode";
import {
  CAPACITY,
  INPUT_MASK,
  MIN_RIDERS,
  RULES,
  STEPS_PER_TICK,
  botInput,
  isInput,
  slotsOf,
  stepWorld,
  toView,
  winnersOf,
  type World,
  type WorldView,
} from "../engine/index.js";
import { BOT_PREFIX, GAME_ID } from "../basics.js";
import { AVATAR, BOT_NAMES, isAvatar, seatName } from "./names.js";
import {
  type Room,
  type Settings,
  type Entry,
  type RoomStage,
  type Entrant,
  type BotInput,
  MAX_WATCHERS,
  PLAY,
  idleBot,
  parseSettings,
  lifecycle,
  createRoom,
  isEntry,
} from "./room.js";
import { encode, decode, hash } from "./checkpoint.js";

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
  /** The game clock: steps simulated, six per log tick. */
  tick: number;
  logTick: number;
  stage: RoomStage;
  matchId: string;
  /** The lobby's settings: the next match's. */
  settings: Settings;
  /** The settings of the match being played. */
  play: Settings;
  seats: SeatView[];
  /** The match's riders in lane order, named as they started. */
  roster: Entrant[];
  /** The winners' ids once `stage` is "over" (several when it is drawn), otherwise none. */
  winners: string[];
  world: WorldView | null;
}

/** Steps every log tick runs: six, always. */
export const MAX_STEPS_PER_TICK = STEPS_PER_TICK;
export const steps = (_room: Room): number => STEPS_PER_TICK;

function decide(room: Room, world: World, clock: number): void {
  const slots = slotsOf(winnersOf(world), world.riders.length);
  if (!slots.length) return;
  room.stage = "over";
  // The match is done with its controls: the next one starts with nothing held.
  room.held = {};
  room.decided = {
    clock,
    winners: slots.map((slot) => world.riders[slot]!.id),
    finishers: room.roster
      .filter((entrant) => {
        const seat = room.seats.get(entrant.id);
        return !entrant.bot && seat && (seat.connected || seat.away === true);
      })
      .map((entrant) => entrant.id)
      .sort(),
  };
}

export function foldTick(
  room: Room,
  creatorId: string,
  streams: ReadonlyMap<string, StreamEntries<Entry>>,
  bot: BotInput = idleBot,
): never[] {
  const tick = room.tick + 1;
  const count = steps(room);
  applyManagementTick(room, tick, creatorId, streams, lifecycle);
  const world = room.world;
  if (room.stage === "running" && world) {
    const input = foldHeldInput(room, streams, tick, (entry) =>
      entry[2] === PLAY && entry[3] === room.matchId
        ? entry[4] & INPUT_MASK
        : undefined,
    );
    const held = world.riders.map(() => 0),
      first = world.riders.map(() => 0);
    for (const [slot, rider] of world.riders.entries()) {
      const [bits, tapped] = input(rider.id, () => {
        const answer = bot(world, slot, room.play.bot);
        return isInput(answer) ? answer : 0;
      });
      held[slot] = bits;
      // The tick's first step also sees what was pressed and let go inside it, so a tap shorter than a tick counts.
      first[slot] = bits | tapped;
    }
    for (let step = 0; step < count; step++)
      stepWorld(world, step === 0 ? first : held);
    if (world.phase === "over")
      decide(room, world, room.simulationTick + count);
  }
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
    winners: room.decided ? [...room.decided.winners] : [],
    world: room.world ? toView(room.world) : null,
  };
}

export type FuseSurgeGame = RollbackGame<Room, Entry, View, never, Settings>;

/**
 * The game with `bot` answering for bot seats. Every device in a room must fold with the same bot, which is why the
 * default is the engine's own (covered by `RULES`); a test passes a typed fake.
 */
export function createFuseSurgeGame(
  bot: BotInput = botInput,
  /** Bots a solo room seats beside its player. */
  soloBots = 3,
): FuseSurgeGame {
  return {
    id: GAME_ID,
    rules: RULES,
    isEntry,
    createRoom,
    createTicker: () => (room, creatorId, streams) =>
      foldTick(room, creatorId, streams, bot),
    // One match is one scope: a round inside it is the engine's, not the room's.
    scope: (room) => ({ matchId: room.matchId, round: 0 }),
    clock: (room) => room.simulationTick,
    steps,
    maxSteps: MAX_STEPS_PER_TICK,
    view,
    hash,
    checkpoint: { leading: 5, encode, decode },
    // Slot then id: an order that depends only on the room, so a device that recovered it from a checkpoint names
    // members exactly as the devices that folded it.
    members: (room) => orderedSeats(room.seats.values()),
    seat: (room, id) => room.seats.get(id),
    stage: (room) => room.stage,
    settings: (room) => room.settings,
    matchSettings: (room) => room.play,
    seating: {
      capacity: CAPACITY,
      minPlayers: MIN_RIDERS,
      maxWatchers: MAX_WATCHERS,
      seatName,
      isAvatar,
      defaultAvatar: AVATAR,
      parseSettings,
      soloSettings: (settings) => ({ ...settings, display: false }),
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
      solo: { name: "You", bots: soloBots },
    },
    text: {
      ...defaultText,
      needTwo: "A match needs two riders: invite a friend or add a bot.",
    },
  };
}

export const fuseSurgeGame: FuseSurgeGame = createFuseSurgeGame();

export * from "./room.js";
export { encode, decode, hash } from "./checkpoint.js";
