import type { RoundView } from "../engine/view.js";
import {
  bodyShape,
  diveEnds,
  FlapClock,
  jumps,
  landings,
  swordOf,
  NO_FLIGHT,
  velocityFlaps,
  type FlightTrace,
} from "./animation.js";
import type { EventFeed } from "./api.js";
import {
  EventLedger,
  HeldPlans,
  isLoud,
  mergePlans,
  NO_ART,
  planEvent,
  planFlap,
  planLanding,
  type Plan,
} from "./effects.js";
import { type Point } from "./hud-model.js";
import type { Sprites } from "./textures.js";
import type { Occurrence } from "./event-ledger.js";
import type { Sizes } from "./metrics.js";

interface FeedContext {
  now: number;
  local: number;
  sprites: Sprites | null;
}
interface Movement {
  flapped: number[];
  landed: ReturnType<typeof landings>;
}

/** Simulation events and movement between feeds. Confirmed audio never plays twice on a rollback. */
export class SceneHistory {
  private readonly ledger = new EventLedger();
  private readonly held = new HeldPlans();
  readonly flaps = new FlapClock();
  readonly holePops = new Map<string, number>();
  /** Where the last Queen to die was when she did, for the ending to close in on. */
  fell: Point | null = null;
  /** Wall-clock second each slot's sword last became ready again. */
  readied: number[] = [];
  /** Wall-clock second each gate last let its Warrior out, each slot last landed (and how hard) and last jumped. */
  gateOpened: number[] = [];
  private landed: { at: number; strength: number }[] = [];
  private jumped: number[] = [];
  private fed: RoundView | null = null;
  private flight: FlightTrace = NO_FLIGHT;

  reset(): void {
    this.holePops.clear();
    this.fell = null;
    this.readied = [];
    this.gateOpened = [];
    this.landed = [];
    this.jumped = [];
    this.ledger.clear();
    this.held.clear();
    this.fed = null;
    this.flight = NO_FLIGHT;
  }

  advance(
    view: RoundView,
    feed: EventFeed,
    { now, local, sprites }: FeedContext,
  ): Plan {
    this.flaps.rewind(view.step);
    const fresh = this.ledger.fresh(feed.ticks);

    const movement = this.noteMovement(view, now);
    const sizes = sprites?.sizes;
    const plans = this.eventPlans(view, feed, fresh, { local, sizes });
    this.addMovement(plans, view, movement, { local, now });
    this.recordEvents(view, fresh, { sizes, now });
    return mergePlans(plans);
  }
  private noteMovement(view: RoundView, now: number): Movement {
    const flapped = this.ledger.freshFlaps(view);
    // The page feeds one view per network tick, so most flaps happen on steps never shown: read them from the fall.
    const moved = this.fed
      ? velocityFlaps(this.fed, view, this.flight)
      : { slots: [], trace: NO_FLIGHT };
    // A dive that ends snaps back to beating wings.
    if (this.fed)
      for (const slot of diveEnds(this.fed, view)) flapped.push(slot);
    const landed = this.fed ? landings(this.fed, view) : [];
    // A Worker's jump on a step never shown still raises its dust.
    if (this.fed)
      for (const slot of jumps(this.fed, view))
        if (!flapped.includes(slot) && this.flaps.since(slot, view.step) > 6)
          flapped.push(slot);

    if (this.fed) this.trackReadiness(this.fed, view, now);
    this.fed = view;
    this.flight = moved.trace;
    for (const slot of moved.slots)
      if (!flapped.includes(slot) && this.flaps.since(slot, view.step) > 2)
        flapped.push(slot);
    for (const slot of flapped) this.flaps.note(slot, view.step);

    return { flapped, landed };
  }
  // A sword that has cooled down glints.

  private trackReadiness(
    previous: RoundView,
    view: RoundView,
    now: number,
  ): void {
    for (const unit of view.units) {
      const was = previous.units[unit.slot];
      if (
        was &&
        view.step > previous.step &&
        swordOf(was) === "cooling" &&
        swordOf(unit) === "ready"
      )
        this.readied[unit.slot] = now;
    }
  }
  private eventPlans(
    view: RoundView,
    feed: EventFeed,
    fresh: Occurrence[],
    { local, sizes }: { local: number; sizes: Sizes | undefined },
  ): Plan[] {
    // Before the art loads the sounds still play; the effects planned without it are dropped by `apply`.
    const plans: Plan[] = [];
    // A tick fed again after a rollback takes back the loud plans it no longer carries.
    for (const { tick, events } of feed.ticks) this.held.retract(tick, events);
    for (const { tick, event } of fresh) {
      const plan = planEvent(event, view, local, sizes ?? NO_ART);
      if (!isLoud(event)) {
        plans.push(plan);
        continue;
      }
      // A loud event shows its particles now and keeps its sound and shake for the tick to be confirmed.
      plans.push({ effects: plan.effects, sounds: [], shake: 0 });
      this.held.hold(tick, event, {
        effects: [],
        sounds: plan.sounds,
        shake: plan.shake,
      });
    }
    const newest = feed.ticks.at(-1)?.tick ?? feed.confirmed;
    plans.push(...this.held.release(feed.confirmed, newest, view));

    return plans;
  }
  private addMovement(
    plans: Plan[],
    view: RoundView,
    { flapped, landed }: Movement,
    { now, local }: Pick<FeedContext, "now" | "local">,
  ): void {
    for (const slot of flapped) {
      const unit = view.units[slot];
      if (!unit) continue;
      plans.push(planFlap(unit, local));
      if (unit.kind === "worker") this.jumped[slot] = now;
    }
    for (const { slot, strength } of landed) {
      const unit = view.units[slot];
      if (!unit) continue;
      this.landed[slot] = { at: now, strength };
      plans.push(planLanding(unit, strength, local));
    }
  }
  private recordEvents(
    view: RoundView,
    fresh: Occurrence[],
    { sizes, now }: { sizes: Sizes | undefined; now: number },
  ): void {
    for (const { event } of fresh) {
      if (event.type === "gateUse") this.gateOpened[event.gate] = now;
      if (event.type === "queenKill") {
        const victim = view.units[event.victim];
        if (victim && sizes)
          this.fell = { x: victim.x, y: victim.y - sizes.queen / 2 };
      }
      if (event.type === "berryDeposit" || event.type === "berryKickIn")
        this.holePops.set(`${event.team}:${event.hole}`, now);
    }
  }
  shapes(view: RoundView, now: number) {
    return view.units.map((unit, slot) => {
      const landed = this.landed[slot];
      return bodyShape(
        unit.kind,
        landed ? now - landed.at : -1,
        landed?.strength ?? 0,
        now - (this.jumped[slot] ?? -9),
      );
    });
  }
  fallen(view: RoundView, ending: number | null) {
    const { winner } = view;
    return winner?.kind === "military" &&
      !view.timeUp &&
      this.fell &&
      ending !== null &&
      ending >= 0
      ? { ...this.fell, team: 1 - winner.team }
      : null;
  }
}
