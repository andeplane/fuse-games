/**
 * Which sheet and frame a unit shows. The view says what a unit is doing on this step (grounded, moving, flapped,
 * diving, carrying); the only memory the renderer adds is how long ago each unit last flapped and which way it is
 * moving vertically.
 */
import type { UnitView, ViewRules } from "../engine/view.js";
import {
  animationFrame,
  frameIndex,
  teamName,
  type ArtManifest,
  type SheetDef,
} from "./manifest.js";

/**
 * Timings chosen for the arcade feel, in seconds. A press plays the whole wing beat once, fast: a tenth of a
 * second for a Queen, a little less for a Warrior. The wings are then held ready, and the falling pose only comes
 * `glide` after the last press.
 */
export const FLAP_SECONDS = { queen: 0.1, warrior: 0.08, glide: 0.27 } as const;
/** Steps one wing beat takes for a kind of unit, and steps after a flap at which the falling pose starts. */
export const beatSteps = (kind: UnitView["kind"], rules: ViewRules): number =>
  (kind === "queen" ? FLAP_SECONDS.queen : FLAP_SECONDS.warrior) * rules.tickHz;
export const glideSteps = (rules: ViewRules): number =>
  FLAP_SECONDS.glide * rules.tickHz;
/** An invulnerable unit blinks white on a cycle of a sixth of a second: this many steps on, as many off. */
export const flashBeatSteps = (rules: ViewRules): number =>
  Math.round((0.167 * rules.tickHz) / 2);
/** A stunned unit blinks white much faster: this many steps on, as many off. */
export const STUN_BEAT_STEPS = 2;
/**
 * Sinking slower than this many pixels a step, or rising, means the wings are working: gravity alone passes it within
 * a few steps. It keeps the wings beating when the page feeds only every third step and most flaps are never seen.
 */
export const WINGS_DY = 1;
export * from "./flight-trace.js";

export interface PoseContext {
  /** The view's rule values: the steps in a second, and the flight the poses read. */
  readonly rules: ViewRules;
  /** The display frame's time in steps, fractional. */
  readonly time: number;
  /** Change of `y` per step: negative while rising. */
  readonly dy: number;
  /** Steps since the unit last flapped or jumped; Infinity when it has not. */
  readonly sinceFlap: number;
  /** A Worker standing in a gate, transforming. */
  readonly inGate: boolean;
}

export interface Pose {
  /** Manifest id of the sheet to draw. */
  readonly sheet: string;
  readonly frame: number;
  /** The name of the animation chosen, for tests and the debug hook. */
  readonly animation: string;
  /** Drawn as the white silhouette this frame. */
  readonly flash: boolean;
}

/** Manifest id of a unit's team sheet: `speed-warrior-pink`, `queen-cyan`. Queens have no speed form. */
export function unitSheet(unit: UnitView): string {
  const speed = unit.speed && unit.kind !== "queen" ? "speed-" : "";
  return `${speed}${unit.kind}-${teamName(unit.team)}`;
}

export const flashing = (
  unit: UnitView,
  time: number,
  rules: ViewRules,
): boolean =>
  unit.stunned
    ? Math.floor(time / STUN_BEAT_STEPS) % 2 === 0
    : unit.invulnerable && Math.floor(time / flashBeatSteps(rules)) % 2 === 0;

function sheetOf(manifest: ArtManifest, id: string): SheetDef {
  const def = manifest.assets[id];
  if (!def) throw new Error(`no sheet ${id}`);
  return def;
}

function workerAnimation(unit: UnitView, context: PoseContext): string {
  if (unit.eaten) return "run";
  // Sitting in a hive hole or riding: still.
  if (unit.riding || unit.depositing) return "idle";
  if (!unit.grounded) return context.dy < 0 ? "jump" : "fall";
  return unit.moving ? "run" : "idle";
}

function beatingWings(context: PoseContext) {
  return context.sinceFlap < glideSteps(context.rules) || context.dy < WINGS_DY;
}

function wingedAnimation(unit: UnitView, context: PoseContext): string {
  // The lunge for as long as the dash carries the unit or the sword can kill; a dive has its own pose.
  if (unit.dashing || (unit.attacking && !unit.diving)) return "attack";
  // Stunned in the air: wings limp.
  if (unit.stunned && !unit.grounded) return "glide";
  if (unit.grounded) return unit.moving ? "walk" : "idle";
  if (unit.diving) return "dive";
  return beatingWings(context) ? "fly" : "glide";
}

export function unitPose(
  manifest: ArtManifest,
  unit: UnitView,
  context: PoseContext,
): Pose {
  const flash = flashing(unit, context.time, context.rules);
  const seconds = context.time / context.rules.tickHz;
  if (unit.kind === "worker" && context.inGate) {
    // Standing between the pillars with empty hands: the berry it paid lies on top of the gate.
    const id = unitSheet({ ...unit, speed: false });
    return {
      sheet: id,
      frame: animationFrame(sheetOf(manifest, id), "idle", seconds),
      animation: "transform",
      flash: false,
    };
  }
  const id = unitSheet(unit);
  const def = sheetOf(manifest, id);
  const sheet = flash && def.flash ? def.flash : id;
  const surface = { sheet, flash, def, seconds };
  if (unit.kind === "worker") return workerPose(unit, context, surface);
  return wingedPose(unit, context, surface);
}

interface PoseSheet {
  sheet: string;
  flash: boolean;
  def: SheetDef;
  seconds: number;
}

function workerPose(
  unit: UnitView,
  context: PoseContext,
  { sheet, flash, def, seconds }: PoseSheet,
): Pose {
  const animation = workerAnimation(unit, context);
  // A Worker in the snail's mouth runs on the spot twice as fast; a speed Worker's legs keep up with it.
  const rate = unit.eaten ? 2 : unit.speed && animation === "run" ? 1.35 : 1;
  const frame = animationFrame(def, animation, seconds * rate);
  const carried = unit.carrying
    ? Object.entries(def.frames).find(
        ([name, index]) => index === frame && def.frames[`${name}Carry`],
      )
    : undefined;
  return {
    sheet,
    frame: carried ? frameIndex(def, `${carried[0]}Carry`) : frame,
    animation: unit.carrying ? `${animation}Carry` : animation,
    flash,
  };
}

function wingedPose(
  unit: UnitView,
  context: PoseContext,
  { sheet, flash, def, seconds }: PoseSheet,
): Pose {
  const animation = wingedAnimation(unit, context);
  if (animation === "fly") {
    // The beat plays once from every flap, so the wings follow the button and not a clock; between presses they
    // are held raised, on the beat's first frame.
    const beat = def.animations.fly?.frames ?? [];
    const length = Math.max(1, beat.length);
    const steps = beatSteps(unit.kind, context.rules);
    // With no flap seen lately the unit is still holding itself up, so the beat runs on the clock.
    const seen = context.sinceFlap < glideSteps(context.rules);
    const since = Math.max(0, seen ? context.sinceFlap : context.time);
    const at =
      seen && since >= steps
        ? 0
        : Math.floor((since / steps) * length) % length;
    return {
      sheet,
      frame: frameIndex(def, beat[at] ?? "flapMid"),
      animation,
      flash,
    };
  }
  const known = def.animations[animation] ? animation : "glide";
  return {
    sheet,
    frame: animationFrame(def, known, seconds),
    animation: known,
    flash,
  };
}

/** The doors slam shut over this many steps once the gate takes the berry. */
export const DOOR_SHUT_STEPS = 6;

export interface GateDoor {
  /** 0 to 1 through the offer: the gate has not taken the berry yet and the Worker may still walk out. */
  readonly offer: number;
  /** How far the doors are shut, 0 to 1: open through the offer, shut within a few steps of the lock. */
  readonly closed: number;
  /** 0 to 1 through the lock, the two seconds the Worker is held. */
  readonly lock: number;
}

/** What a gate's doors show at `progress` (0 to 1 of the whole stay, as the view gives it). */
export function gateDoor(progress: number, rules: ViewRules): GateDoor {
  const steps = Math.max(0, Math.min(1, progress)) * rules.gateSteps;
  if (steps < rules.gateOffer)
    return { offer: steps / rules.gateOffer, closed: 0, lock: 0 };
  const held = steps - rules.gateOffer;
  return {
    offer: 1,
    closed: Math.min(1, (held + 1) / DOOR_SHUT_STEPS),
    lock: Math.min(1, held / rules.gateLock),
  };
}

export * from "./action-pose.js";
