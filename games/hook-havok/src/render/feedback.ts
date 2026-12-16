import type { WorldView } from "../engine/view.js";
import { idleBreath } from "./showcase-timeline.js";
import { ballColor } from "./balls.js";
import { POWER_STYLE } from "./power-ups.js";
import {
  poseState,
  poseFrame,
  poseRotation,
  poseStretch,
} from "./actor-pose.js";

export type Cue =
  | "power"
  | "expire"
  | "shield"
  | "dash"
  | "jump"
  | "land"
  | "fire"
  | "attach"
  | "release"
  | "respawn"
  | "impact"
  | "pop"
  | "hiss"
  | "clink"
  | "boom";
export interface Burst {
  kind: Cue | "vanish" | "air-jump" | "throw" | "blasted";
  x: number;
  y: number;
  at: number;
  direction?: number;
  target?: string;
  color?: number;
}
interface Frame {
  old: WorldView;
  view: WorldView;
  ms: number;
  subject: string | undefined;
  cues: Cue[];
}
type Power = WorldView["keepers"][number]["power"]["kind"];

function hookCues({ old, view, cues }: Frame) {
  if (
    old.hook.phase === "ready" &&
    (view.hook.phase === "flying" || view.hook.phase === "attached")
  )
    cues.push("fire");
  if (old.hook.phase !== "attached" && view.hook.phase === "attached")
    cues.push("attach");
  if (old.hook.phase === "attached" && view.hook.phase !== "attached")
    cues.push("release");
}

function airJump({ view, old }: Frame, powered: boolean) {
  return (
    !view.dash &&
    view.vy < 0 &&
    ((old.airJump && !view.airJump) ||
      (powered && view.bonusJumps < old.bonusJumps))
  );
}

function cueColor(
  kind: Cue,
  { view, old }: Frame,
  acquired: Power | undefined,
  was: Power | undefined,
) {
  if (kind === "pop")
    return ballColor(
      old.combat.balls.find(
        (b) => !view.combat.balls.some((n) => n.id === b.id),
      )?.id ?? 1,
    );
  if (kind === "dash") return POWER_STYLE.dash.color;
  const power =
    kind === "power" ? acquired : kind === "expire" ? was : undefined;
  return power ? POWER_STYLE[power].color : undefined;
}

/** Cosmetic history only: never feeds inputs or changes the simulation. */
export class Feedback {
  private previous?: WorldView;
  private through = -1;
  private bursts: Burst[] = [];
  private subject?: string;
  private poseAt?: number;
  private stride = 0;
  private running = false;
  reset(): void {
    this.previous = undefined;
    this.through = -1;
    this.bursts = [];
    this.subject = undefined;
    this.poseAt = undefined;
    this.stride = 0;
    this.running = false;
  }
  update(view: WorldView, ms: number): Cue[] {
    const subject = view.localId ?? view.keepers[0]?.id;
    if (this.previous && subject !== this.subject) this.reset();
    this.subject = subject;
    this.bursts = this.bursts.filter((b) => ms - b.at < 400);
    if (view.tick <= this.through) return [];
    const old = this.previous;
    this.previous = view;
    this.through = view.tick;
    if (!old) return [];
    if (view.tick - old.tick > 12) {
      this.bursts = [];
      this.stride = 0;
      this.running = false;
      this.poseAt = ms;
      return [];
    }
    const cues: Cue[] = [];
    const frame = { old, view, ms, subject, cues };
    this.lifeEvents(frame);
    const { pickup, was, now } = this.powerCues(frame);
    if (
      old.experiment === view.experiment &&
      view.combat.hits > old.combat.hits &&
      view.combat.impact.tick > old.tick
    )
      cues.push(view.experiment === "target" ? "impact" : "pop");
    this.movementCues(frame, !!now);
    this.emit(frame, pickup?.kind, was);
    this.playerHit(frame);
    this.bursts = this.bursts.slice(-12);
    return cues;
  }
  private lifeEvents({ old, view, subject, ms }: Frame) {
    const wasIn = old.contest.entries.find((entry) => entry.id === subject);
    const nowOut = view.contest.entries.find((entry) => entry.id === subject);
    const blasted = view.knockouts.find(
      (k) => k.target === subject && k.tick > old.tick,
    );
    if (blasted)
      this.bursts.push({
        kind: "blasted",
        x: blasted.x,
        y: blasted.y,
        at: ms,
        target: subject,
      });
    else if (view.deaths > old.deaths || (wasIn && !wasIn.out && nowOut?.out))
      this.bursts.push({
        kind: "vanish",
        x: old.x,
        y: Math.min(view.size.height - 30, old.feet),
        at: ms,
      });
    const beforeThrows = old.keepers.find((k) => k.id === subject)?.tally
      .thrown;
    const afterThrows = view.keepers.find((k) => k.id === subject)?.tally
      .thrown;
    if (
      old.charge > 0 &&
      !view.charge &&
      !view.respawn &&
      !blasted &&
      (beforeThrows === undefined || (afterThrows ?? 0) > beforeThrows)
    )
      this.bursts.push({ kind: "throw", x: view.x, y: view.feet, at: ms });
  }
  private powerCues({ old, view, ms, subject, cues }: Frame) {
    // Power-ups: a pickup, a Shield that popped, or one that ran out or was spent.
    const pickup = view.pickupEvents.find(
        (e) => e.by === subject && e.tick > old.tick,
      ),
      popped = view.shieldPops.find(
        (e) => e.target === subject && e.tick > old.tick,
      ),
      was = old.keepers.find((k) => k.id === subject)?.power.kind,
      now = view.keepers.find((k) => k.id === subject)?.power.kind;
    if (pickup) cues.push("power");
    if (popped) {
      cues.push("shield");
      this.bursts.push({
        kind: "shield",
        x: popped.x,
        y: popped.y + 28,
        at: ms,
        color: POWER_STYLE.shield.color,
      });
    } else if (
      was &&
      !now &&
      !pickup &&
      view.deaths === old.deaths &&
      !view.respawn
    )
      cues.push("expire");
    if (!old.dash && view.dash > 0) cues.push("dash");

    return { pickup, was, now };
  }
  private movementCues(frame: Frame, powered: boolean) {
    const { view, old, cues, ms } = frame;
    if (old.respawn && !view.respawn) cues.push("respawn");
    else if (
      !view.respawn &&
      Math.hypot(view.x - old.x, view.feet - old.feet) < 100
    ) {
      if (old.grounded && !view.grounded && view.vy < 0) cues.push("jump");
      // An air jump, the ordinary one or one a power added; a dash is not a jump.
      if (airJump(frame, powered)) {
        cues.push("jump");
        this.bursts.push({ kind: "air-jump", x: view.x, y: view.feet, at: ms });
      }
      if (!old.grounded && view.grounded && old.vy > 60) cues.push("land");
      hookCues(frame);
    }
  }
  private emit(
    frame: Frame,
    acquired: Power | undefined,
    was: Power | undefined,
  ) {
    const { view, cues, ms } = frame;
    for (const kind of cues) {
      // The Shield's burst is where it popped, pushed above.
      if (kind === "shield") continue;
      const color = cueColor(kind, frame, acquired, was);
      const contact =
        kind === "impact" || kind === "pop"
          ? view.combat.impact
          : kind === "attach"
            ? view.hook
            : undefined;
      this.bursts.push({
        kind,
        ...(color === undefined ? {} : { color }),
        x: contact ? contact.x : view.x,
        y: contact ? contact.y : view.feet,
        at: ms,
      });
    }
  }
  private playerHit({ view, old, cues, ms }: Frame) {
    if (view.hit && view.hit.tick > old.tick) {
      cues.push("impact");
      const victim = view.keepers.find(
        (keeper) => keeper.id === view.hit!.target,
      );
      this.bursts.push({
        kind: "impact",
        x: view.hit.x,
        y: view.hit.y,
        at: ms,
        target: view.hit.target,
        direction: Math.atan2(
          victim?.body.vy ?? 0,
          victim?.body.vx || view.facing,
        ),
      });
    }
  }
  active(): readonly Burst[] {
    return this.bursts;
  }
  private latest() {
    let landing: Burst | undefined,
      fired: Burst | undefined,
      jumped: Burst | undefined,
      released: Burst | undefined,
      arrived: Burst | undefined,
      threw: Burst | undefined,
      struck: Burst | undefined;
    // Keep the newest cue of each kind without allocating reversed copies per keeper.
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i]!;
      switch (burst.kind) {
        case "land":
          landing ??= burst;
          break;
        case "fire":
          fired ??= burst;
          break;
        case "jump":
          jumped ??= burst;
          break;
        case "release":
          released ??= burst;
          break;
        case "respawn":
          arrived ??= burst;
          break;
        case "throw":
          threw ??= burst;
          break;
        case "impact":
          if (burst.target !== undefined && burst.target === this.subject)
            struck ??= burst;
          break;
      }
    }

    return { landing, fired, jumped, released, arrived, threw, struck };
  }
  private advanceStride(running: boolean, ms: number, speed: number) {
    // Integrate only presentation time; idle/action transitions restart at contact.
    const delta = Math.max(0, Math.min(50, ms - (this.poseAt ?? ms)));
    this.poseAt = ms;
    if (running) {
      this.stride = this.running
        ? (this.stride + (Math.abs(speed) * delta) / 150000) % 1
        : 0;
      this.running = true;
    } else {
      this.stride = 0;
      this.running = false;
    }
  }
  pose(view: WorldView, ms: number, reduced: boolean) {
    const { landing, fired, jumped, released, arrived, threw, struck } =
      this.latest();
    const fade = (b: Burst | undefined, duration: number) =>
      b ? Math.max(0, 1 - (ms - b.at) / duration) : 0;
    const compression = reduced ? 0 : fade(landing, 180);
    const firing = fade(fired, 100),
      recoil = reduced ? 0 : firing;
    const entry = fade(arrived, 260),
      hit = fade(struck, 200),
      release = fade(released, 160);
    const takeoff = fade(jumped, 130),
      throwing = fade(threw, 180);
    const weights = {
      hit,
      throwing,
      firing,
      entry,
      compression,
      takeoff,
      recoil,
      release,
      struck,
    };
    const state = poseState(view, weights);
    this.advanceStride(state === "run" && !reduced, ms, view.vx);
    const frame = poseFrame(state, this.stride);
    const stretch = poseStretch(view, reduced, state, weights);
    return {
      state,
      frame,
      texture: state === "run" ? ("run" as const) : ("actor" as const),
      alpha: reduced ? 1 : 1 - entry * 0.35,
      scaleX: 1 - stretch * 0.45,
      scaleY: state === "idle" && !reduced ? idleBreath(ms) : 1 + stretch,
      rotation: reduced ? 0 : poseRotation(view, state, weights),
    };
  }
}
