import { type Stage } from "fuse-netcode";
import {
  STEPS_PER_TICK,
  campLeft,
  toView,
  type HeroKind,
  type WorldView,
} from "../engine/index.js";
import { type AxeHistoryReceipt } from "./activity.js";
import {
  LAST_STAGE,
  heroOf,
  bySlot,
  type Room,
  type Tally,
  type Outcome,
  type Settings,
} from "./room.js";

export interface SeatView {
  id: string;
  name: string;
  slot: number;
  bot: boolean;
  connected: boolean;
  away: boolean;
  watcher: boolean;
  /** The hero this seat plays in the next run (in a run, the one it plays now); null for a watcher. */
  hero: HeroKind | null;
}
/** A hero of the run's tallies: this stage's, and the whole run's so far (this stage's included). */
export interface TallyView {
  seat: number;
  kind: HeroKind;
  stage: { damage: number; knockdowns: number };
  run: { damage: number; knockdowns: number };
}
/** What the screen renders. */
export interface View {
  /** The game clock: simulation steps. */
  tick: number;
  logTick: number;
  stage: Stage;
  matchId: string;
  round: number;
  /** The run's last stage: a cleared one wins it. */
  lastStage: number;
  settings: Settings;
  seats: SeatView[];
  world: WorldView | null;
  /**
   * Log ticks left on the stage-clear tally or camp's clock (between stages, rounded up), or the continue countdown (a
   * run with every hero out).
   */
  countdown: number;
  /** This stage's continue is spent. */
  continued: boolean;
  outcome: Outcome;
  /** Every hero of the run, in seat order; empty in the lobby. */
  tally: TallyView[];
  history: AxeHistoryReceipt[];
}

function tallyView(room: Room, row: Tally): TallyView {
  const hero = room.world?.heroes.find((each) => each.seat === row.seat),
    stage = hero
      ? { damage: hero.damage, knockdowns: hero.knockdowns }
      : { damage: 0, knockdowns: 0 };
  // While a stage runs nothing of it is banked yet; once it has ended the bank holds it.
  const live = room.stage === "running";
  return {
    seat: row.seat,
    kind: row.kind,
    stage,
    run: {
      damage: row.damage + (live ? stage.damage : 0),
      knockdowns: row.knockdowns + (live ? stage.knockdowns : 0),
    },
  };
}
export function view(room: Room): View {
  return {
    tick: room.tick * STEPS_PER_TICK,
    logTick: room.tick,
    stage: room.stage,
    matchId: room.matchId,
    round: room.round,
    settings: { ...room.settings },
    seats: [...room.seats.values()].sort(bySlot).map((seat) => ({
      id: seat.id,
      name: seat.name,
      slot: seat.slot,
      bot: seat.bot,
      connected: seat.connected,
      away: seat.away === true,
      watcher: seat.watcher === true,
      hero: seat.watcher ? null : heroOf(seat),
    })),
    world: room.world ? toView(room.world) : null,
    lastStage: LAST_STAGE,
    countdown: room.world?.camp
      ? Math.ceil(campLeft(room.world) / STEPS_PER_TICK)
      : room.until > room.tick
        ? room.until - room.tick
        : 0,
    continued: room.continued,
    outcome: room.outcome,
    history: structuredClone(room.history),
    tally: room.tally.map((row) => tallyView(room, row)),
  };
}
