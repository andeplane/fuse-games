import { MAX_DT, MAX_PARTICLES, clamp, finite } from "./gunship-state.js";
export type ParticleKind =
  "exhaust" | "smoke" | "soot" | "spark" | "shred" | "fire" | "wisp";

/** One cosmetic particle in world px. */
export interface Particle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Seconds lived and seconds to live. */
  age: number;
  life: number;
  /** Start and end radius (px), and spin (radians, for shreds). */
  size: number;
  grow: number;
  spin: number;
}

/** Downward pull (px/s²) on sparks, shreds and other falling bits. */
const GRAVITY: Partial<Record<ParticleKind, number>> = {
  spark: 320,
  shred: 360,
  smoke: -28,
  soot: -36,
};
/** Air drag (1/s) per kind: exhaust and fire slow down fast. */
const DRAG: Partial<Record<ParticleKind, number>> = {
  exhaust: 3,
  fire: 4,
  wisp: 2,
  smoke: 0.8,
  soot: 0.8,
  shred: 0.6,
};

/** A gunship's cosmetic particles and the generator that scatters them; `seed` makes a run repeatable. */
export interface Particles {
  readonly list: Particle[];
  /** Linear congruential generator state. */
  rng: number;
  /** Fractional particles owed per emitter, so low rates still emit at the right average. */
  readonly owed: Record<string, number>;
}

export function createParticles(seed: number): Particles {
  return { list: [], rng: (seed * 2654435761 + 1) >>> 0, owed: {} };
}

/** A cosmetic random number in [0, 1). */
export function random(p: Particles): number {
  p.rng = (Math.imul(p.rng, 1664525) + 1013904223) >>> 0;
  return p.rng / 4294967296;
}

/** Adds a particle, replacing the oldest once `MAX_PARTICLES` are alive. */
export function addParticle(p: Particles, particle: Particle): void {
  if (p.list.length < MAX_PARTICLES) {
    p.list.push(particle);
    return;
  }
  let oldest = 0;
  for (let i = 1; i < p.list.length; i++)
    if (
      p.list[i]!.age / p.list[i]!.life >
      p.list[oldest]!.age / p.list[oldest]!.life
    )
      oldest = i;
  p.list[oldest] = particle;
}

/** How many particles an emitter running at `rate` per second owes after `dt`; keeps the fraction for next time. */
export function owed(
  p: Particles,
  emitter: string,
  rate: number,
  dt: number,
): number {
  const total =
    (p.owed[emitter] ?? 0) +
    Math.max(0, finite(rate)) * clamp(finite(dt), 0, MAX_DT);
  const n = Math.floor(total);
  p.owed[emitter] = total - n;
  return n;
}

/** Ages, moves and drops particles after `dt` seconds (capped at `MAX_DT`). */
export function advanceParticles(p: Particles, dt: number): void {
  const d = clamp(finite(dt), 0, MAX_DT);
  let kept = 0;
  for (const q of p.list) {
    q.age += d;
    if (q.age >= q.life) continue;
    const drag = Math.exp(-(DRAG[q.kind] ?? 0) * d);
    q.vx *= drag;
    q.vy = q.vy * drag + (GRAVITY[q.kind] ?? 0) * d;
    q.x += q.vx * d;
    q.y += q.vy * d;
    if (q.kind === "shred") q.spin += d * 9;
    p.list[kept++] = q;
  }
  p.list.length = kept;
}

/** Fraction of its life a particle has lived, 0 to 1. */
export const lived = (q: Particle): number => clamp(q.age / q.life, 0, 1);

/** Radius (px) of a particle now. */
export const radiusOf = (q: Particle): number =>
  q.size + (q.grow - q.size) * lived(q);
