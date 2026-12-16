/** Shared audiovisual instructions and their position on the arena. */
import type { UnitView } from "../engine/view.js";
import type { Sizes } from "./metrics.js";
import { VIEW_WIDTH } from "./layout.js";
export type SoundName =
  | "flap"
  | "jump"
  | "land"
  | "pickup"
  | "deposit"
  | "kick"
  | "bounce"
  | "attack"
  | "glance"
  | "stomp"
  | "gateEnter"
  | "gateLock"
  | "gateUse"
  | "gateClaim"
  | "kill"
  | "queenKill"
  | "snailMount"
  | "snailCatch"
  | "snailEat"
  | "respawn"
  | "regrow"
  /** The page's own, from the countdown over the arena: a beep a second, then the start. */
  | "countdown"
  | "go"
  | "victoryMilitary"
  | "victoryEconomy"
  | "victorySnail"
  /** The sting the losing side hears instead of the winner's. */
  | "defeat";

export interface SoundCue {
  readonly name: SoundName;
  /** 0 to 1; things the local player did are louder than things that happened elsewhere. */
  readonly volume: number;
  /** -1 (left) to 1 (right), from where on the screen it happened. */
  readonly pan: number;
}

export type Tone = "team" | "berry" | "gold" | "white";

/** A sheet from the manifest played once at a point. */
export interface SpriteEffect {
  readonly kind: "sprite";
  readonly sheet: string;
  readonly x: number;
  readonly y: number;
  readonly flip: boolean;
  /** The unit this stands in for while it plays: that slot is not drawn. */
  readonly slot?: number;
}

/** Square pixels thrown outward. */
export interface BurstEffect {
  readonly kind: "burst";
  readonly x: number;
  readonly y: number;
  readonly tone: Tone;
  readonly team: number;
  readonly count: number;
  /** Pixels per second at launch, and seconds each lives. */
  readonly speed: number;
  readonly life: number;
  /** Side of each pixel; a mix of one and two when left out. */
  readonly size?: number;
  /** Pixels per second squared pulling them down; a spark's weight when left out. */
  readonly gravity?: number;
  /** Seconds before they appear. */
  readonly delay?: number;
}

/** A white disc that grows to `radius` and fades over `life` seconds. */
export interface FlareEffect {
  readonly kind: "flare";
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly life: number;
}

/** Pixels that rise from a strip `width` wide, starting over `seconds`. */
export interface FountainEffect {
  readonly kind: "fountain";
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly tone: Tone;
  readonly team: number;
  readonly count: number;
  readonly seconds: number;
}

/** An expanding outline. */
export interface RingEffect {
  readonly kind: "ring";
  readonly x: number;
  readonly y: number;
  readonly tone: Tone;
  readonly team: number;
  readonly radius: number;
}

/** A few characters that rise and fade. */
export interface TextEffect {
  readonly kind: "text";
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly tone: Tone;
  readonly team: number;
}

export type Effect =
  | SpriteEffect
  | BurstEffect
  | RingEffect
  | TextEffect
  | FlareEffect
  | FountainEffect;

export interface Plan {
  readonly effects: readonly Effect[];
  readonly sounds: readonly SoundCue[];
  /** Camera shake to start, 0 to 1: only a Queen's death shakes the picture. */
  readonly shake: number;
}

export const NOTHING: Plan = {
  effects: [],
  sounds: [],
  shake: 0,
};

/**
 * Art heights before the art has loaded: sounds are planned with these so an event fed early still plays, and the
 * effects planned with them are dropped, since there is nothing to draw them with yet.
 */
export const NO_ART: Sizes = Object.freeze({
  worker: 0,
  warrior: 0,
  queen: 0,
  gate: 0,
  snail: 0,
  snailFront: 0,
});

/** Height of a unit's middle above its feet, for effects centred on the body. The art's, not the hitbox's. */
export const bodyLift = (
  unit: Pick<UnitView, "kind"> | undefined,
  sizes: Partial<Sizes> | undefined,
): number => Math.round(((unit && sizes?.[unit.kind]) ?? 0) / 2);

const centreX = VIEW_WIDTH / 2;
export const panOf = (x: number): number =>
  Math.max(-1, Math.min(1, (x - centreX) / centreX)) * 0.7;

/** Several plans as one: effects and sounds in order, the strongest shake. */
export function mergePlans(plans: readonly Plan[]): Plan {
  return {
    effects: plans.flatMap((plan) => plan.effects),
    sounds: plans.flatMap((plan) => plan.sounds),
    shake: Math.max(0, ...plans.map((plan) => plan.shake)),
  };
}
