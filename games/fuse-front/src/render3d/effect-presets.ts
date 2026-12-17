/** Colours and artist-controlled presets. Sizes are in tiles and lifetime in milliseconds. */
import type { Rgb } from "./particle-pool.js";

/** Linear HDR colours: above 1 they bloom. */
// prettier-ignore
export const colors = {
  fire: [3.6, 1.5, 0.4], flash: [4.5, 3, 1.5], spark: [5, 3, 1], smoke: [0.16, 0.14, 0.13], dust: [0.62, 0.5, 0.36],
  debris: [0.08, 0.07, 0.06], scorch: [0.03, 0.025, 0.02], gold: [7, 5.2, 1.4], heal: [1.6, 6, 1.2],
  shield: [1.4, 3.6, 7], drop: [8, 3, 1.4], beam: [5, 7, 9], snipe: [9, 2.4, 1.6], cloak: [1.2, 2.8, 4.4],
  hijack: [4.4, 1.2, 6.5], dash: [1.6, 4.2, 6.5], flare: [9, 1.8, 1], ember: [6, 2.4, 0.5],
} as const satisfies Record<string, Rgb>;
export const TEAM_GLOW: readonly Rgb[] = [[3.2, 1, 0.5], [0.6, 1.3, 3.6]]; // prettier-ignore

interface Aura {
  rgb: Rgb;
  rings: readonly { radius: number; delay?: number }[];
  scaleRings?: boolean;
  rise: number;
  flash?: { height: number; power: number; life: number };
}

/** Ground rings and rising motes that mark buffs and rank changes. */
export const AURAS: Record<
  "rally" | "fortify" | "blitz" | "ironHide" | "levelUp",
  Aura
> = {
  rally: {
    rgb: colors.heal,
    scaleRings: true,
    rise: 16,
    rings: [{ radius: 1 }, { radius: 0.7, delay: 220 }],
  },
  fortify: {
    rgb: colors.shield,
    scaleRings: true,
    rise: 20,
    rings: [{ radius: 1 }, { radius: 0.6, delay: 200 }],
    flash: { height: 1.5, power: 4, life: 500 },
  },
  blitz: {
    rgb: colors.dash,
    rise: 14,
    rings: [{ radius: 2.5 }, { radius: 1.6, delay: 150 }],
  },
  ironHide: { rgb: colors.shield, rise: 10, rings: [{ radius: 1.2 }] },
  levelUp: {
    rgb: colors.gold,
    rise: 22,
    rings: [{ radius: 1.2 }, { radius: 0.8, delay: 160 }],
  },
};

export interface Streak {
  rgb: Rgb;
  width: number;
  life: number;
  lift?: number;
}
export interface Sparks {
  rgb: Rgb;
  count: number;
  speed: number;
}
export interface Smoke {
  rgb: Rgb;
  count: number;
  speed: number;
  size: number;
}

export const beams = {
  sentry: { rgb: colors.beam, width: 0.22, life: 320 },
  supply: { rgb: colors.drop, width: 0.5, life: 520 },
  respawn: { rgb: colors.beam, width: 0.3, life: 600 },
  snipe: { rgb: colors.snipe, width: 0.03, life: 300, lift: 0.95 },
  hijack: { rgb: colors.hijack, width: 0.06, life: 420 },
  pulse: { rgb: colors.hijack, width: 0.03, life: 300 },
  repair: { rgb: colors.heal, width: 0.04, life: 480 },
} as const satisfies Record<string, Streak>;
export const bursts = {
  snipe: { rgb: colors.spark, count: 12, speed: 4 },
  hijack: { rgb: colors.hijack, count: 10, speed: 3 },
  repair: { rgb: colors.spark, count: 6, speed: 2 },
  sentry: { rgb: colors.spark, count: 8, speed: 2 },
  chimney: { rgb: colors.ember, count: 10, speed: 5 },
} as const satisfies Record<string, Sparks>;
export const clouds = {
  snipe: { rgb: colors.smoke, count: 1, speed: 0.2, size: 0.06 },
  cloak: { rgb: colors.cloak, count: 4, speed: 0.3, size: 0.15 },
  mine: { rgb: colors.dust, count: 2, speed: 0.3, size: 0.12 },
  sentry: { rgb: colors.dust, count: 6, speed: 0.4, size: 0.2 },
  chimney: { rgb: colors.smoke, count: 8, speed: 1.4, size: 0.2 },
  dash: { rgb: colors.dust, count: 1, speed: 0.3, size: 0.12 },
} as const satisfies Record<string, Smoke>;
