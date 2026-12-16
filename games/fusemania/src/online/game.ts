import {
  orderedSeats,
  hashCheckpointJson,
  applyManagementTick,
  defaultText,
  type LifecycleHooks,
  type ManagedRoom,
  type ManagementEntry,
  type RollbackGame,
} from "fuse-netcode";
import {
  CAPACITY,
  LEAD_IN_MS,
  SCORE_MODE,
  SOLO_LEAD_IN_MS,
  createWorld,
  ranking,
  stepWorld,
  toView,
  type Input,
  type Library,
  type World,
  type WorldView,
} from "../engine/index.js";
import { BOT_PREFIX, GAME_ID } from "../basics.js";
import { AVATAR, BOT_NAMES, isAvatar, seatName } from "./names.js";
import { captureHistoryReceipts, type FusemaniaReceipt } from "./result.js";
import {
  settleSession,
  standings,
  type Session,
  type SessionView,
} from "./session.js";
import {
  entryValidation,
  PLAY,
  PICK,
  READY,
  LOBBY_READY,
  MAX_WATCHERS,
  seedOf,
} from "./game-entries.js";
import { encode, decodeRoom } from "./game-checkpoint.js";
import {
  awaited,
  collectReadiness,
  collectInputs,
  riders,
  retainVotes,
  keepsVote,
  type Streams,
} from "./game-inputs.js";

export {
  PLAY,
  PICK,
  READY,
  LOBBY_READY,
  HOLD_TICKS,
  MAX_WATCHERS,
  MAX_CHARTS,
  seedOf,
} from "./game-entries.js";

export { SESSION_LENGTHS, SESSION_SCORES, standings } from "./session.js";
export type {
  Session,
  SessionScore,
  SessionTotal,
  SessionView,
} from "./session.js";

/**
 * Fusemania behind the netcode's `RollbackGame`. The room keeps the seats, the lobby's settings (the song, the mode
 * and the chart a seat plays unless it picked its own) and one match. One log tick folds the management entries and
 * every rider's key presses, each stamped with the song time its device heard, then moves the song by one tick.
 */
export interface Settings {
  /** One shared screen with phones as controllers. */
  display: boolean;
  /** The song's id in the library. */
  song: string;
  /** `SCORE_MODE` or `BATTLE_MODE`. */
  mode: number;
  /** The chart a seat plays unless it picked one: an index into the song's charts, easiest first. */
  chart: number;
  /** How many songs one session plays: one of `SESSION_LENGTHS`. One is a single song with no session around it. */
  songs: number;
  /** A session's songs are drawn at random instead of picked by the host. */
  random: boolean;
}

/**
 * A key of this seat moved (or its power-up button was pressed) in the match numbered `epoch`, at song time `ms`.
 * The epoch counts the room's matches, so a late entry from the last match never plays in this one.
 */
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: typeof PLAY,
  epoch: number,
  code: number,
  ms: number,
];
/** This seat plays chart `chart` from the next match on. */
export type PickEntry = [
  seq: number,
  tick: number,
  kind: typeof PICK,
  chart: number,
];
/**
 * This device is done getting the song of the match numbered `epoch`: it has the audio, or it will not play any
 * (muted, a phone that is a pad, a file that would not load).
 */
export type ReadyEntry = [
  seq: number,
  tick: number,
  kind: typeof READY,
  epoch: number,
];
/** A human seat's readiness for one lobby configuration. Separate from downloading a started song. */
export type LobbyReadyEntry = [
  seq: number,
  tick: number,
  kind: typeof LOBBY_READY,
  revision: number,
  slot: number,
  ready: boolean,
];
export type OwnEntry = PlayEntry | PickEntry | ReadyEntry | LobbyReadyEntry;
export type Entry = ManagementEntry<Settings> | OwnEntry;
/** A started song that stands at its first moment until every device has its audio. */
export interface Hold {
  /** Log ticks waited so far: at most `HOLD_TICKS`. */
  ticks: number;
  /** The members whose devices are done, sorted. */
  ready: string[];
  /**
   * The shared screen is waited for too: the room's creator when it holds no seat, which is the TV of a shared
   * screen room. It plays the song for everyone, and the seats cannot speak for it.
   */
  screen: boolean;
}

/** The room's size, whatever library the game is made with: what the service sizes its rooms by. */
export const ROOM = {
  seating: { capacity: CAPACITY, maxWatchers: MAX_WATCHERS },
} as const;
/** Bump this peer protocol for incompatible room or gameplay changes. Ranked replay has its own version. */
const ROOM_RULES = "fusemania-11-activity-duration-2";
export type RoomStage = "lobby" | "running" | "over";

/** A rider of the current match as it started: the result names them even if the seat is gone by the end. */
export interface Entrant {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  chart: number;
}
/** The finished match, frozen on the tick it was decided so every replica reports the same thing. */
export interface Decided {
  /** The log tick it was decided on: a report waits until it is confirmed. */
  clock: number;
  winner: string;
  /** The humans still seated when it ended, sorted: who can attest the result. */
  finishers: string[];
}

export interface Room extends ManagedRoom<Settings> {
  tick: number;
  matchStartTick: number;
  matchId: string;
  /** Matches this room has started. */
  epoch: number;
  stage: RoomStage;
  /** The settings the current match plays with, fixed at its start. */
  play: Settings;
  /** The chart each seat picked for itself, by member id. */
  picks: Record<string, number>;
  /** A revision of the shared lobby settings and the human seats that accepted it. */
  lobbyReady: { revision: number; ids: string[] };
  /** The match's riders in slot order; empty in the lobby. */
  roster: Entrant[];
  decided: Decided | null;
  world: World | null;
  /** The session the room is in the middle of, or just finished; null when it plays single songs. */
  session: Session | null;
  /** The running song waits for its devices to have the audio; null once it moves, and outside a match. */
  hold: Hold | null;
  /** Up to eight recent parents, each with at most ten song receipts and its final aggregate. */
  recentResults: FusemaniaReceipt[][];
}

export interface SeatView {
  id: string;
  name: string;
  avatarId: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  away: boolean;
  watcher: boolean;
  /** The chart the seat will play in the next match. */
  chart: number;
}
/** What the screen renders. Outcomes are read from here, never from events, so a rollback's correction shows. */
export interface View {
  /** The log tick. */
  tick: number;
  stage: RoomStage;
  matchId: string;
  epoch: number;
  /** The lobby's settings: what the next match plays. */
  settings: Settings;
  /** The settings of the match being played. */
  play: Settings;
  seats: SeatView[];
  lobbyReady: string[];
  roster: Entrant[];
  /** The winner's id once `stage` is "over", otherwise "". */
  winner: string;
  world: WorldView | null;
  session: SessionView | null;
  /**
   * Who a started song still waits for (their devices are getting its audio): the seats by id and whether the
   * shared screen is one of them. Null when the song is not held.
   */
  waiting: { ids: string[]; screen: boolean } | null;
}

const sameSettings = (a: Settings, b: Settings): boolean =>
  a.song === b.song &&
  a.chart === b.chart &&
  a.mode === b.mode &&
  a.display === b.display &&
  a.songs === b.songs &&
  a.random === b.random;

export function unreadyGuests<
  T extends {
    id: string;
    bot: boolean;
    connected: boolean;
    watcher?: boolean;
  },
>(seats: readonly T[], ready: readonly string[], host: string): T[] {
  const humans = seats.filter(
    (seat) => !seat.bot && seat.connected && !seat.watcher,
  );
  return humans.length <= 1
    ? []
    : humans.filter((seat) => seat.id !== host && !ready.includes(seat.id));
}

function playSong(room: Room, library: Library, inputs: Input[], tick: number) {
  const world = room.world;
  // A held song stands at its first moment: nothing is judged and the song time does not move.
  if (room.stage === "running" && world && !room.hold) {
    // Riders in roster order, each one's inputs as it wrote them.
    inputs.sort((a, b) => a.slot - b.slot);
    stepWorld(library, world, inputs);
    if (world.phase === "over") {
      room.stage = "over";
      room.decided = {
        clock: tick,
        winner: room.roster[ranking(library, world)[0]!]!.id,
        finishers: room.roster
          .filter((entrant) => {
            const seat = room.seats.get(entrant.id);
            return (
              !entrant.bot && seat && (seat.connected || seat.away === true)
            );
          })
          .map((entrant) => entrant.id)
          .sort(),
      };
      settleSession(room, library);
      captureHistoryReceipts(library, room);
    }
  }
}

export type FusemaniaGame = RollbackGame<Room, Entry, View, never, Settings> & {
  /** The songs this game plays. */
  library: Library;
};

function createRoom(matchId: string, settings: Settings): Room {
  return {
    tick: 0,
    matchStartTick: 0,
    matchId,
    epoch: 0,
    stage: "lobby",
    seats: new Map(),
    settings: { ...settings },
    play: { ...settings },
    picks: {},
    lobbyReady: { revision: 0, ids: [] },
    roster: [],
    decided: null,
    world: null,
    session: null,
    hold: null,
    recentResults: [],
  };
}

function resetMatch(room: Room, matchId: string): void {
  room.matchId = matchId;
  room.play = { ...room.settings };
  room.stage = "lobby";
  room.roster = [];
  room.decided = null;
  room.world = null;
  room.hold = null;
  room.lobbyReady = { revision: room.tick + 1, ids: [] };
}
/** Starts a match for the seats, in seat order, or leaves the room in its lobby when nobody is seated. */
function beginMatch(library: Library, room: Room): void {
  const seated = riders(room);
  if (seated.length < 1) return;
  const charts = library.song(room.play.song)?.charts.length ?? 1;
  const roster = seated.map((seat, index) => ({
    id: seat.id,
    name: seat.name,
    slot: index,
    bot: seat.bot,
    chart: Math.min(
      (seat.bot ? undefined : room.picks[seat.id]) ?? room.play.chart,
      charts - 1,
    ),
  }));
  const world = createWorld(
    library,
    room.play.song,
    room.play.mode,
    seedOf(room.matchId),
    roster,
    roster.length === 1 ? SOLO_LEAD_IN_MS : LEAD_IN_MS,
  );
  if (!world) return;
  room.matchStartTick = room.tick;
  room.roster = roster;
  room.world = world;
  room.stage = "running";
  room.epoch++;
  room.hold = { ticks: 0, ready: [], screen: false };
}

/**
 * The song a random session plays next, from the match's id: one it has not played yet while there is one, and
 * otherwise any but the last.
 */
function draw(
  library: Library,
  session: Session,
  id: string,
): string | undefined {
  const all = library.songs.map((song) => song.id);
  const last = session.songs[session.songs.length - 1];
  let pool = all.filter((song) => !session.songs.includes(song));
  if (!pool.length) pool = all.filter((song) => song !== last);
  if (!pool.length) pool = all;
  return pool[seedOf(id) % pool.length];
}
/**
 * Starts the next song. With more than one song a session it is a song of the session: the one the room is in the
 * middle of, or a new session when there is none, the last one is finished or the host changed its length.
 */
function startSong(library: Library, room: Room, id: string): void {
  resetMatch(room, id);
  let session = room.play.songs > 1 ? room.session : null;
  if (
    room.play.songs > 1 &&
    (!session ||
      session.done >= session.length ||
      session.length !== room.play.songs)
  )
    session = {
      id,
      length: room.play.songs,
      done: 0,
      songs: [],
      totals: [],
    };
  if (session) {
    // A song that was given up is not one of the session's.
    session.songs.length = session.done;
    const song = room.play.random ? draw(library, session, id) : undefined;
    if (song !== undefined) {
      // The lobby shows the song that was drawn, as it shows one the host picked.
      room.play.song = song;
      room.settings = { ...room.settings, song };
    }
  }
  room.session = session;
  beginMatch(library, room);
  if (session && room.stage === "running") session.songs.push(room.play.song);
}

function hash(room: Room): string {
  return hashCheckpointJson([room.tick, ...encode(room)]);
}

function roomView(library: Library, room: Room): View {
  const charts = library.song(room.settings.song)?.charts.length ?? 1;
  return {
    tick: room.tick,
    stage: room.stage,
    matchId: room.matchId,
    epoch: room.epoch,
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
      chart: Math.min(
        (seat.bot ? undefined : room.picks[seat.id]) ?? room.settings.chart,
        charts - 1,
      ),
    })),
    lobbyReady: [...room.lobbyReady.ids],
    roster: room.roster.map((entrant) => ({ ...entrant })),
    winner: room.decided?.winner ?? "",
    world: room.world ? toView(library, room.world) : null,
    session: room.session
      ? {
          id: room.session.id,
          length: room.session.length,
          done: room.session.done,
          songs: [...room.session.songs],
          standings: standings(room.session.totals),
        }
      : null,
    waiting:
      room.stage === "running" && room.hold
        ? { ids: awaited(room, room.hold), screen: room.hold.screen }
        : null,
  };
}

function manageSeats(
  library: Library,
  lifecycle: Omit<LifecycleHooks<Room, Settings>, "start">,
  room: Room,
  creatorId: string,
  streams: Streams,
  tick: number,
) {
  const previousSettings = room.settings;
  const retainedVotes = retainVotes(room);
  applyManagementTick(room, tick, creatorId, streams, {
    ...lifecycle,
    start(room, id, origin) {
      const ready =
        room.lobbyReady.revision !== tick &&
        sameSettings(previousSettings, room.settings)
          ? retainedVotes().filter((id) => keepsVote(room, id, streams, tick))
          : [];
      if (
        !unreadyGuests(riders(room), ready, origin?.author ?? creatorId).length
      )
        startSong(library, room, id);
    },
  });
  if (room.stage === "lobby" && room.lobbyReady.revision !== tick) {
    if (!sameSettings(previousSettings, room.settings))
      room.lobbyReady = { revision: tick, ids: [] };
    else room.lobbyReady.ids = retainedVotes();
  }
}

/**
 * The game over a library of songs: the bundled one for rooms, or one with a loaded simfile for a solo run.
 * `soloBots` is how many AI rivals a solo run starts with.
 */
export function createFusemaniaGame(
  library: Library,
  soloBots = 0,
): FusemaniaGame {
  const { parseSettings, isEntry } = entryValidation(library);
  const decode = (fields: readonly unknown[], tick: number) =>
    decodeRoom(library, parseSettings, fields, tick);

  const lifecycle: Omit<LifecycleHooks<Room, Settings>, "start"> = {
    stage: (room) => room.stage,
    maxWatchers: MAX_WATCHERS,
    parseSettings,
    botAvatar: AVATAR,
    rematch: (room, id) => startSong(library, room, id),
    lobby(room, id) {
      resetMatch(room, id);
      const session = room.session;
      // A finished session is over; one in the middle waits in the lobby for its next song.
      if (session && session.done >= session.length) room.session = null;
      else if (session) session.songs.length = session.done;
    },
  };

  function foldTick(room: Room, creatorId: string, streams: Streams): never[] {
    const tick = room.tick + 1;
    manageSeats(library, lifecycle, room, creatorId, streams, tick);
    const inputs = collectInputs(room, streams, tick);
    collectReadiness(room, creatorId, streams, tick);
    playSong(room, library, inputs, tick);
    room.tick = tick;
    return [];
  }

  return {
    library,
    id: GAME_ID,
    rules: ROOM_RULES,
    isEntry,
    createRoom,
    createTicker: () => foldTick,
    scope: (room) => ({ matchId: room.matchId, round: 0 }),
    clock: (room) => room.tick,
    steps: () => 1,
    maxSteps: 1,
    view: (room) => roomView(library, room),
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
      ...ROOM.seating,
      minPlayers: 1,
      seatName,
      isAvatar,
      defaultAvatar: AVATAR,
      parseSettings,
      soloSettings: (settings) => ({ ...settings, display: false }),
      sharedScreen: (settings) => settings.display,
      botId(room, pending) {
        // Never an id the match or the session remembers, so a new bot is not mistaken for a departed one in the
        // result, and does not start with a departed one's session total.
        let number = 1;
        const taken = (id: string) =>
          room.seats.has(id) ||
          pending.has(id) ||
          room.roster.some((entrant) => entrant.id === id) ||
          room.session?.totals.some((total) => total.id === id) === true;
        while (taken(`${BOT_PREFIX}${number}`)) number++;
        return `${BOT_PREFIX}${number}`;
      },
      botName: (slot) => BOT_NAMES[slot % BOT_NAMES.length]!,
      solo: { name: "You", bots: soloBots },
    },
    text: {
      ...defaultText,
      solo: "Solo",
      needTwo: "Take a seat to start.",
    },
  };
}

/** The settings a library's first song starts a room with. */
export const defaultSettings = (library: Library): Settings => ({
  display: false,
  song: library.songs[0]?.id ?? "",
  mode: SCORE_MODE,
  chart: 1,
  songs: 1,
  random: false,
});
