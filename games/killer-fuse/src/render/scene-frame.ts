import type { RoundView, UnitView } from "../engine/view.js";
import { type BodyShape, type FlapClock } from "./animation.js";
import { type Danger } from "./hud-model.js";
import { type Ghosts, type EffectPool } from "./particles.js";

export const INK = "#05061a";

export interface SceneFrame {
  /** The blended view to draw and its time in steps. */
  readonly view: RoundView;
  readonly time: number;
  /** Wall-clock seconds, for things that move whether or not the game does. */
  readonly now: number;
  /** Change of y per step by slot, for jump and fall poses. */
  readonly dy: readonly number[];
  readonly localSlot: number;
  /** The page asked for the local player's unit to be outlined. */
  readonly highlight: boolean;
  readonly names: readonly string[];
  readonly flaps: FlapClock;
  readonly pool: EffectPool;
  /** After-images of diving and speed units: the scene leaves them and draws them. */
  readonly ghosts: Ghosts;
  /** How each slot's body is squashed or stretched this frame. */
  readonly shapes: readonly BodyShape[];
  /** Wall-clock second each gate last let its Warrior out. */
  readonly gateOpened: readonly number[];
  /** Wall-clock second each slot's sword last became ready again. */
  readonly readied: readonly number[];
  /** Where the Queen whose death won the round fell, and her team, once the ending shows it. */
  readonly fallen: {
    readonly x: number;
    readonly y: number;
    team: number;
  } | null;
  /** Wall-clock second each hole was last filled, keyed `team:hole`. */
  readonly holePops: ReadonlyMap<string, number>;
  readonly danger: Danger;
  /** Camera offset this frame; far layers follow it less. */
  readonly shakeX: number;
  readonly shakeY: number;
}

export interface UnitPaint {
  unit: UnitView;
  rank: number;
  inGate: boolean;
  stood: { x: number; y: number } | undefined;
}
