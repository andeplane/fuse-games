/** Deduplicate replayed steps and retain speculative cues until they are confirmed. */
import type { GameEvent, RoundView } from "../engine/view.js";
import type { Plan } from "./effect-plan.js";

/**
 * One log tick's events as the page hears of them from the netcode: in the engine's order, stamped with the game
 * clock after the tick (`View.tick`), which is what the netcode stamps its events and the confirmed tick with.
 */
export interface TickEvents {
  readonly tick: number;
  readonly events: readonly GameEvent[];
}

/** What `advance` is fed with a view: the ticks since the last feed, oldest first, and how far history is final. */
export interface EventFeed {
  readonly ticks: readonly TickEvents[];
  /** The game clock through which no rollback can change what happened; -1 while nothing is confirmed. */
  readonly confirmed: number;
}

/** One event the ledger let through: which tick it was on and where in that tick's list. */
export interface Occurrence {
  readonly tick: number;
  readonly index: number;
  readonly event: GameEvent;
}

/**
 * What an event is about: its type and the slots and places it names, never the pixel it happened at, so a
 * rollback that moves a clash by a pixel says the same thing and one that changes who died says another.
 */
export const contentKey = (event: GameEvent): string =>
  Object.entries(event)
    .filter(([field]) => field !== "x" && field !== "y")
    .map(([, value]) => value)
    .join(",");

/**
 * A plain key of one event in one tick: the tick, the event's content and which repeat of that content it is
 * within the tick (`nth`, from 0), not its place in the tick's list, which a rollback shifts by inserting or
 * removing an earlier event without changing the later ones.
 */
export const eventKey = (tick: number, nth: number, event: GameEvent): string =>
  `${tick}:${contentKey(event)}#${nth}`;

/** Keys with the time they were first seen, forgotten once far behind the newest, or all at once far before it. */
class Seen {
  private readonly at = new Map<string, number>();
  private newest = 0;

  constructor(private readonly horizon: number) {}

  /** Moves the horizon to `time` and says whether `key` is new; `keep` is the time it is forgotten by. */
  first(key: string, time: number, keep = time): boolean {
    this.reach(time);
    if (this.at.has(key)) return false;
    this.at.set(key, keep);
    return true;
  }

  clear(): void {
    this.at.clear();
    this.newest = 0;
  }

  /** A time far behind the newest one is a new round: forget everything. Otherwise drop what is too old to return. */
  private reach(time: number): void {
    if (time < this.newest - this.horizon) this.at.clear();
    if (time < this.newest - this.horizon || time > this.newest)
      this.newest = time;
    if (this.at.size > this.horizon * 4)
      for (const [key, at] of this.at)
        if (at < this.newest - this.horizon) this.at.delete(key);
  }

  get size(): number {
    return this.at.size;
  }
}

/**
 * Remembers which events and flaps have already fired. An event's key is its tick, its own content and which repeat
 * of that content it is within the tick (`eventKey`), so a tick fed again is silent, a rollback that adds or drops
 * an event beside it leaves the rest silent, and one that changes what happened still shows the new outcome. Flaps
 * are keyed by the round's step, which is what the view carries.
 */
export class EventLedger {
  private readonly events: Seen;
  private readonly flaps: Seen;

  /** `horizon` is in game-clock steps, for both scales: ten seconds. */
  constructor(horizon = 600) {
    this.events = new Seen(horizon);
    this.flaps = new Seen(horizon);
  }

  /** The events of `ticks` that have not fired before, oldest tick first and in order within a tick. */
  fresh(ticks: readonly TickEvents[]): Occurrence[] {
    const found: Occurrence[] = [];
    for (const { tick, events } of ticks) {
      const repeats = new Map<string, number>();
      events.forEach((event, index) => {
        const content = contentKey(event),
          nth = repeats.get(content) ?? 0;
        repeats.set(content, nth + 1);
        const first =
          // A round is won once: a rollback may move the winning tick, and the sting must not play again for it.
          event.type === "victory"
            ? this.events.first(
                `won:${event.team},${event.kind}`,
                tick,
                Infinity,
              )
            : this.events.first(eventKey(tick, nth, event), tick);
        if (first) found.push({ tick, index, event });
      });
    }
    return found;
  }

  /** A new round: everything may happen again. */
  clear(): void {
    this.events.clear();
    this.flaps.clear();
  }

  /** The slots that flapped or jumped on this step and have not been reported for it before. */
  freshFlaps(view: RoundView): number[] {
    return view.units
      .filter(
        (unit) =>
          unit.flapped &&
          !unit.dead &&
          this.flaps.first(`${view.step}:flap,${unit.slot}`, view.step),
      )
      .map((unit) => unit.slot);
  }

  get size(): number {
    return this.events.size + this.flaps.size;
  }
}

/** Loud: a death, a Queen's death and the win. Their sound and shake wait for the tick to be confirmed. */
export const isLoud = (event: GameEvent): boolean =>
  event.type === "kill" ||
  event.type === "queenKill" ||
  event.type === "victory";

/**
 * Whether `view` still shows what a loud event said: a rollback that erased a kill leaves its victim alive, and one
 * that undid the win leaves the round undecided. A respawn takes seconds and a win stands to the end, so the few
 * ticks before confirmation cannot clear either.
 */
export function stands(event: GameEvent, view: RoundView): boolean {
  switch (event.type) {
    case "kill":
    case "queenKill":
      return view.units[event.victim]?.dead === true;
    case "victory":
      return (
        view.winner !== null &&
        view.winner.team === event.team &&
        view.winner.kind === event.kind
      );
    default:
      return true;
  }
}

/** A held plan is let go once this many game-clock steps have passed without its tick being confirmed. */
export const HELD_PATIENCE = 120;

/**
 * What a loud event is the one of: a unit dies once before it respawns, whoever the rollback credits and whichever
 * tick it settles on, and a round is won once. Held plans with the same identity are one plan.
 */
export const loudIdentity = (event: GameEvent): string =>
  event.type === "kill" || event.type === "queenKill"
    ? `${event.type}:${event.victim}`
    : event.type === "victory"
      ? `won:${event.team},${event.kind}`
      : contentKey(event);

/**
 * The loud parts of a plan, kept until the tick they happened on is confirmed (no rollback can take them back) and
 * played only if the view still shows the outcome. Particles are cheap to be wrong about and are not held: the
 * body is gone from the picture at once and its specks fly with it. A tick that stays unconfirmed for `patience`
 * steps (a peer gone quiet) is played anyway if it stands, rather than never.
 */
export class HeldPlans {
  private held: { tick: number; event: GameEvent; plan: Plan }[] = [];

  constructor(
    private readonly patience = HELD_PATIENCE,
    private readonly limit = 64,
  ) {}

  /**
   * Holds `plan`; a plan already held for the same death or win (`loudIdentity`) is replaced by it, since a rollback
   * that moved the kill to another tick or credited another killer re-emits it, and the victim died once.
   */
  hold(tick: number, event: GameEvent, plan: Plan): void {
    const identity = loudIdentity(event);
    this.held = this.held.filter(
      (entry) => loudIdentity(entry.event) !== identity,
    );
    this.held.push({ tick, event, plan });
    if (this.held.length > this.limit)
      this.held.splice(0, this.held.length - this.limit);
  }

  /**
   * `tick` was fed again with `events`: whatever was held for it and is not among them any more was undone by the
   * rollback, and is dropped before it can be confirmed.
   */
  retract(tick: number, events: readonly GameEvent[]): void {
    const kept = new Set(events.map(contentKey));
    this.held = this.held.filter(
      (entry) => entry.tick !== tick || kept.has(contentKey(entry.event)),
    );
  }

  /**
   * The plans whose tick is confirmed, or `patience` steps behind `newest`, and whose outcome `view` still shows,
   * in order; the rest of those are dropped.
   */
  release(confirmed: number, newest: number, view: RoundView): Plan[] {
    const due: Plan[] = [];
    this.held = this.held.filter(({ tick, event, plan }) => {
      if (tick > confirmed && newest - tick < this.patience) return true;
      if (stands(event, view)) due.push(plan);
      return false;
    });
    return due;
  }

  clear(): void {
    this.held = [];
  }

  get size(): number {
    return this.held.length;
  }
}
