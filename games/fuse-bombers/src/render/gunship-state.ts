/** Hit circle radius (px) the gunship art is drawn for: the flight kernel's gunship radius (a test pins them equal). */
export const GUNSHIP_RADIUS = 30;
/** Hit circle radius (px) the ghost art is drawn for: the flight kernel's ghost radius. */
export const GHOST_RADIUS = 18;

/** Speed (px/s) a gunship must fly the other way before its hull turns round, so hovering never flickers. */
export const FACING_SPEED = 20;
/** Seconds the hull takes to turn round (its drawn width passes through zero). */
export const TURN_TIME = 0.28;
/** Bob amplitude (base units: 1/30 of a gunship's hit radius, 1/18 of a ghost's) and period (s). Cosmetic. */
export const BOB = { amplitude: 1.6, period: 2.6 } as const;
/** Largest cosmetic lean (radians) at full speed; the hull pitches bow-down into its motion. */
export const MAX_BANK = 0.14;
/** Speed (px/s) at which the lean is full. */
export const BANK_SPEED = 200;
/** Rotor spin (revolutions per second) when idle and at full thrust, and the most the rotors tilt into thrust. */
export const ROTOR = { idle: 2.2, full: 9, tilt: 0.5 } as const;
/** How long a hit flash and a shield flash last (s). */
export const FLASH_TIME = 0.16;
export const SHIELD_FLASH_TIME = 0.24;
/** How long the wreck animation runs after the gunship is destroyed (s); the art is hidden after it. */
export const WRECK_TIME = 1.6;
/** The last part of the wreck (s) in which the falling hull fades out. */
export const WRECK_FADE = 0.7;
/** How fast the falling hull tips over (radians per second of wreck), toward its bow. */
export const WRECK_SPIN = 1.7;
/** Longest frame the animation advances by in one go, so a backgrounded tab does not dump a burst of particles. */
export const MAX_DT = 0.1;
/** Most particles one gunship or ghost keeps; the oldest makes way. */
export const MAX_PARTICLES = 72;

/** What the art is told each frame, in the engine's terms. Angles are radians, 0 = right, π/2 = up, y grows down. */
export interface GunshipState {
  /** Centre of the hit circle (world px). */
  readonly x: number;
  readonly y: number;
  /** Launcher angle: any value, a full circle. */
  readonly angle: number;
  readonly hp: number;
  readonly maxHp: number;
  /** Shield strength, 0 (none) to 1 (full). */
  readonly shield: number;
  /** The launcher can fire now. */
  readonly loaded: boolean;
  /** Reload progress while not loaded, 0 to 1. */
  readonly reload: number;
  /** Velocity (px/s). */
  readonly vx: number;
  readonly vy: number;
  /** Held thrust direction, each -1 to 1 (y grows down): the engine's `thrustDirection` of the held bits. */
  readonly thrustX: number;
  readonly thrustY: number;
  readonly alive: boolean;
}

/** What the ghost art is told each frame. */
export interface GhostState {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly thrustX: number;
  readonly thrustY: number;
  /** A bomb hangs under the ghost, ready to drop. */
  readonly loaded: boolean;
}

/** The input to `stepPose`: the part of a gunship's or ghost's state that drives animation. */
export interface PoseInput {
  readonly vx: number;
  readonly thrustX: number;
  readonly thrustY: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly shield: number;
  readonly alive: boolean;
}

/** Hull health stage: 0 intact, 1 smoking (half HP or less), 2 burning and sparking (a quarter or less). */
export type DamageStage = 0 | 1 | 2;

export interface Pose {
  /** Seconds of animation so far. */
  readonly time: number;
  /** The way the hull points: 1 right, -1 left. */
  readonly facing: 1 | -1;
  /** The hull's drawn x scale, easing from -1 to 1 (or back) as it turns round. */
  readonly turn: number;
  /** Cosmetic vertical offset of the drawn ship, in base units (1/30 of a gunship's hit radius, 1/18 of a ghost's). */
  readonly bob: number;
  /** Cosmetic lean, radians clockwise on screen. */
  readonly bank: number;
  /** Rotor spin (rev/s) and blade phase (radians). */
  readonly rotorSpin: number;
  readonly rotorPhase: number;
  /** Rotor tilt into the thrust, radians clockwise on screen (world terms; the drawing mirrors it with the hull). */
  readonly rotorTilt: number;
  /** Hit and shield flash strength, 1 at the hit fading to 0. */
  readonly flash: number;
  readonly shieldFlash: number;
  readonly damage: DamageStage;
  /** Seconds since the gunship was destroyed; -1 while alive, `Infinity` when it was never seen alive. */
  readonly wreck: number;
  /** True on the one update in which a ship that was alive is seen destroyed, and only if it was not already
   * exploding a moment ago: it keys the wreck burst, which must not fire twice for one destruction. */
  readonly died: boolean;
  /** Seconds before another destruction may burst again: a rollback that flickers a ship dead, alive, dead must not
   * explode it twice. 0 when free. */
  readonly burstHold: number;
  /** Last seen hp, shield and alive, for spotting hits and destruction. */
  readonly hp: number;
  readonly shield: number;
  readonly alive: boolean;
}

export const clamp = (v: number, lo: number, hi: number): number =>
  v < lo ? lo : v > hi ? hi : v;
export const finite = (v: number, fallback = 0): number =>
  Number.isFinite(v) ? v : fallback;
