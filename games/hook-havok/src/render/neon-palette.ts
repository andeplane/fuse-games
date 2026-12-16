export const NEON = {
  cyan: 0x38e8ff,
  magenta: 0xff45e6,
  amber: 0xffb640,
  violet: 0x9a7bff,
  red: 0xff3350,
  gold: 0xffd45c,
} as const;
/** Deterministic noise so the skyline is the same on every device. */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
