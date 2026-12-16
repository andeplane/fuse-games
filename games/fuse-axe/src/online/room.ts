import {
  hasLogPosition,
  isManagementEntry,
  uint32,
  type ManagedRoom,
  type ManagementEntry,
  type SeatRecord,
  type Stage,
} from "fuse-netcode";
import {
  CAPACITY,
  STAGES as PLANS,
  isInput,
  type HeroKind,
  type World,
} from "../engine/index.js";
import {
  isHero,
  playerKey,
  seatHero,
  validMatchId,
  validName,
} from "./names.js";
import { type AxeHistoryReceipt } from "./activity.js";

/**
 * Fuse Axe behind the netcode's `RollbackGame`. The room keeps the seats and the run: the stage the party is on
 * (`round`), that stage's world (between stages, the cleared one's and then the camp's), the clock of a stage-clear
 * tally or a continue countdown (`until`), whether the stage's continue is spent, the run's banked tallies and, once
 * it is over, its outcome. One log tick folds the management entries; then, in a run, a CONTINUE while the countdown
 * runs, each hero's held controls and `STEPS_PER_TICK` simulation steps, and the stage flow (`runTick`); between
 * stages, the tally's clock, then camp's controls and steps (`campTick`); in the lobby and once the run is over, each
 * member's hero pick.
 */
export const PLAY = 0,
  PICK = 1,
  CONTINUE = 2;
/**
 * A seat's held control bits from this tick on, for the run and stage it names: in play, or at the camp after that
 * stage, which the tally between them parts (it lets go of every control).
 */
export type PlayEntry = [
  seq: number,
  tick: number,
  kind: typeof PLAY,
  matchId: string,
  round: number,
  bits: number,
];
/**
 * A seated member's hero for the next run: its own entry, applied only in the lobby or once the run is over. Camp
 * between stages is part of the run, whose heroes are the ones it set out with, so a pick there changes nothing.
 */
export type PickEntry = [
  seq: number,
  tick: number,
  kind: typeof PICK,
  hero: HeroKind,
];
/**
 * A hero's vote to continue the run and stage it names once every hero is out. The fold takes it only from a present
 * human seat playing a hero of the run, only while the countdown runs and only once a stage: the first one folded
 * revives the party, and any other (a duplicate, a late one, one for another run or stage) changes nothing.
 */
export type ContinueEntry = [
  seq: number,
  tick: number,
  kind: typeof CONTINUE,
  matchId: string,
  round: number,
];
export type Entry =
  ManagementEntry<Settings> | PlayEntry | PickEntry | ContinueEntry;
/** Whether the fold applies `PICK` entries in `stage`: in the lobby and once the run is over, never in a run or camp. */
export const picksApply = (stage: Stage): boolean =>
  stage === "lobby" || stage === "over";

export const MAX_WATCHERS = 5;
/**
 * A run's stages, in order: Ashen Village, Wyrmbone Pass, the Drowned Crypt, then Vorhal's Keep (`STAGES` in the
 * engine); clearing the last, Vorhal fallen, wins it.
 */
export const LAST_STAGE = PLANS.length;
/** Log ticks (50 ms each) the stage-clear tally shows before the run goes on: 6 s. */
export const CLEAR_TICKS = 120;
/** Log ticks the party has to continue once every hero is out: 10 s. */
export const CONTINUE_TICKS = 200;
/** How a run ended: "" until it is over. */
export const OUTCOMES = ["", "victory", "defeat"] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** One hero of the run's tallies: hit points taken from enemies, and enemies knocked down. */
export interface Tally {
  seat: number;
  kind: HeroKind;
  damage: number;
  knockdowns: number;
}

/** The room's settings: so far only whether it is one shared screen with phones as controllers. */
export interface Settings {
  display: boolean;
}

export const DEFAULT_SETTINGS: Settings = { display: false };
/** The settings a log entry or a checkpoint carries, exactly; anything else is refused. */
export function parseSettings(raw: unknown): Settings | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return;
  const { display } = raw as Record<string, unknown>;
  return Object.keys(raw).length === 1 && typeof display === "boolean"
    ? { display }
    : undefined;
}

export interface Room extends ManagedRoom<Settings> {
  tick: number;
  /** The run's id, which seeds its worlds. */
  matchId: string;
  /** The stage the run is on, from 1; 0 in the lobby. Camp after a stage keeps its number. */
  round: number;
  stage: Stage;
  /** Each hero's held bits by member id, from the latest entry its seat logged this stage (or its camp). */
  held: Record<string, number>;
  /**
   * The stage's world; between stages, the cleared one's while its tally shows, then the camp's (`World.camp`), whose
   * heroes are the ones still seated and which ends on its own (`campOver`).
   */
  world: World | null;
  /**
   * The log tick a clock runs out at, 0 when none runs: between stages, the stage-clear tally's; in a run whose heroes
   * are all out, the continue countdown's. The fold acts on the first tick at or past it.
   */
  until: number;
  /** The party has spent this stage's continue: the next time every hero is out, the run is lost. */
  continued: boolean;
  /** How the run ended, once it is `over`; "" before. */
  outcome: Outcome;
  /**
   * Every hero of the run, in seat order, with its tallies over the stages that have ended: a stage's are banked
   * from its world when it is cleared or lost, so they outlive it. While a stage runs, its own are the world's.
   */
  tally: Tally[];
  history: AxeHistoryReceipt[];
}

const payloads = {
  name: validName,
  avatar: isHero,
  settings: (value: unknown) => parseSettings(value) !== undefined,
  memberKey: playerKey,
  matchKey: validMatchId,
  capacity: CAPACITY,
};
export function isEntry(raw: unknown): raw is Entry {
  if (isManagementEntry(raw, payloads)) return true;
  if (!hasLogPosition(raw)) return false;
  if (raw[2] === PICK) return raw.length === 4 && isHero(raw[3]);
  if (raw[2] !== PLAY && raw[2] !== CONTINUE) return false;
  if (!validMatchId(raw[3]) || !uint32(raw[4])) return false;
  return raw[2] === PLAY
    ? raw.length === 6 && isInput(raw[5])
    : raw.length === 5;
}

export function createRoom(matchId: string, settings: Settings): Room {
  return {
    tick: 0,
    matchId,
    round: 0,
    stage: "lobby",
    seats: new Map(),
    settings: { ...settings },
    held: {},
    world: null,
    until: 0,
    continued: false,
    outcome: "",
    tally: [],
    history: [],
  };
}

export const bySlot = (a: SeatRecord, b: SeatRecord) =>
  a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Seats in slot order, watchers excluded. */
const riders = (room: Room): SeatRecord[] =>
  [...room.seats.values()].filter((seat) => !seat.watcher).sort(bySlot);
/** The rider in `slot`, if any. A scan, not `riders`: the fold asks for every hero's seat on every tick. */
export function seatAt(room: Room, slot: number): SeatRecord | undefined {
  for (const seat of room.seats.values())
    if (!seat.watcher && seat.slot === slot) return seat;
  return undefined;
}

/** Who sets out on a new run: every seat that is here, stepped away or a bot. */
export const entrants = (room: Room) =>
  riders(room).filter((seat) => seat.connected || seat.away || seat.bot);
/** The hero a seat plays: its own pick (the log guard and the checkpoint only let a hero in), or a bot its seat's. */
export const heroOf = (seat: SeatRecord): HeroKind =>
  seat.bot ? seatHero(seat.slot) : (seat.avatarId as HeroKind);

/**
 * The seat playing the hero in `slot` of `kind`: the slot's rider, if it plays that hero. In a run every hero has one
 * (`consistent`); between stages the netcode gives up a seat that leaves, and a newcomer may take the slot.
 */
export function playerOf(
  room: Room,
  slot: number,
  kind: HeroKind,
): SeatRecord | undefined {
  const seat = seatAt(room, slot);
  return seat && heroOf(seat) === kind ? seat : undefined;
}
