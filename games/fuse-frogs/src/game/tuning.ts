/**
 * Every number that sets the feel of a Fuse Frogs run, in one place to tune after playing. Changing any value changes
 * the rules: bump `RULES` in `game.ts` in the same commit so two builds never disagree in one room.
 */
export interface Band {
  /** The first swarm (1-based, the board the player is on) this band applies to. */
  fromSwarm: number;
  minFrogs: number;
  maxFrogs: number;
  /** Frogs of the smaller colour, before the clamp to half the board. */
  minMinority: number;
  maxMinority: number;
  /** Time added when a board of this band is cleared, ms. */
  bonusMs: number;
}

export const TUNING = {
  /** The clock a run starts with, ms. */
  startMs: 20_000,
  /** The clock never holds more than this, ms. */
  capMs: 25_000,
  /** A room's 3-2-1 before everyone's first board; solo starts at once. */
  roomCountdownMs: 3_000,
  /** The first board: an easy read, `frogs` with `minority` of a random colour. */
  firstBoard: { frogs: 4, minority: 1 },
  bands: [
    {
      fromSwarm: 1,
      minFrogs: 4,
      maxFrogs: 6,
      minMinority: 1,
      maxMinority: 2,
      bonusMs: 1_500,
    },
    {
      fromSwarm: 5,
      minFrogs: 6,
      maxFrogs: 9,
      minMinority: 2,
      maxMinority: 3,
      bonusMs: 1_250,
    },
    {
      fromSwarm: 13,
      minFrogs: 8,
      maxFrogs: 12,
      minMinority: 2,
      maxMinority: 5,
      bonusMs: 1_000,
    },
  ] satisfies Band[],
  /** The clock warns (colour plus a second cue) in its last stretch, ms. */
  warnMs: 5_000,
} as const;

/** The most frogs any band can deal: the bits of a board fit in this many. */
export const MAX_FROGS = 12;
/** How many layout silhouettes the generator picks from (see `render/layout.ts`). */
export const SHAPES = 4;
