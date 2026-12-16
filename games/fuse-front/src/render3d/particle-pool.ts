/** How a particle draws: a camera-facing glow or smoke puff, a streak along its `d`, a ring or a decal on the ground. */
export const Mode = {
  Glow: 0,
  Smoke: 1,
  Streak: 2,
  Ring: 3,
  Decal: 4,
} as const;
export type Mode = (typeof Mode)[keyof typeof Mode];
/** Additive modes go to the glow mesh; the rest blend over. */
export const additive = (mode: number) =>
  mode === Mode.Glow || mode === Mode.Streak || mode === Mode.Ring;

/** Floats per particle: position, velocity, fall, birth, life, size from and to, colour, alpha, mode, streak. */
const STRIDE = 19;
// prettier-ignore
const X = 0, Y = 1, Z = 2, VX = 3, VY = 4, VZ = 5, FALL = 6, BORN = 7, LIFE = 8, S0 = 9, S1 = 10, R = 11, A = 14,
  MODE = 15, DX = 16;

export type Rgb = readonly [number, number, number];
/** A particle to spawn; omitted fields are zero (no motion, no fall, no streak). */
export interface Spawn {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  /** Downward acceleration in tiles per second². */
  fall?: number;
  born: number;
  life: number;
  size: number;
  grow?: number;
  rgb: Rgb;
  alpha: number;
  mode: Mode;
  dx?: number;
  dy?: number;
  dz?: number;
}

/** One frame's instances for a particle mesh: position, streak, (size, alpha, mode, age) and colour. */
export class Frame {
  count = 0;
  constructor(
    readonly capacity: number,
    readonly pos = new Float32Array(capacity * 3),
    readonly dir = new Float32Array(capacity * 3),
    readonly data = new Float32Array(capacity * 4),
    readonly rgb = new Float32Array(capacity * 3),
  ) {}
}

/**
 * A fixed ring of particles: a spawn takes the next slot, so once full the oldest gives way. A particle born in the
 * future (a shell's trail, a delayed blast) waits unseen until its time.
 */
export class Particles {
  private readonly f: Float32Array;
  private cursor = 0;
  constructor(readonly capacity: number) {
    this.f = new Float32Array(capacity * STRIDE);
    this.clear();
  }

  // prettier-ignore
  spawn(p: Spawn): void {
    const o = this.cursor * STRIDE, f = this.f;
    this.cursor = (this.cursor + 1) % this.capacity;
    f[o + X] = p.x; f[o + Y] = p.y; f[o + Z] = p.z;
    f[o + VX] = p.vx ?? 0; f[o + VY] = p.vy ?? 0; f[o + VZ] = p.vz ?? 0; f[o + FALL] = p.fall ?? 0;
    f[o + BORN] = p.born; f[o + LIFE] = p.life; f[o + S0] = p.size; f[o + S1] = p.grow ?? p.size;
    f[o + R] = p.rgb[0]; f[o + R + 1] = p.rgb[1]; f[o + R + 2] = p.rgb[2]; f[o + A] = p.alpha; f[o + MODE] = p.mode;
    f[o + DX] = p.dx ?? 0; f[o + DX + 1] = p.dy ?? 0; f[o + DX + 2] = p.dz ?? 0;
  }

  /** Particles alive at `now` (born and not yet expired). */
  live(now: number): number {
    let n = 0;
    for (let o = 0; o < this.f.length; o += STRIDE) if (this.alive(o, now)) n++;
    return n;
  }

  clear(): void {
    for (let o = 0; o < this.f.length; o += STRIDE) this.f[o + LIFE] = -1;
  }

  private alive(o: number, now: number): boolean {
    const age = now - this.f[o + BORN]!;
    return age >= 0 && age < this.f[o + LIFE]!;
  }

  /** Appends the live particles at `now` to `glow` (additive modes) or `blend`; a full frame drops the rest. */
  // prettier-ignore
  render(now: number, glow: Frame, blend: Frame): void {
    const f = this.f;
    for (let o = 0; o < f.length; o += STRIDE) {
      if (!this.alive(o, now)) continue;
      const out = additive(f[o + MODE]!) ? glow : blend;
      if (out.count === out.capacity) continue;
      const i = out.count++, age = now - f[o + BORN]!, t = age / 1000, k = age / f[o + LIFE]!;
      out.pos[i * 3] = f[o + X]! + f[o + VX]! * t;
      out.pos[i * 3 + 1] = f[o + Y]! + f[o + VY]! * t - 0.5 * f[o + FALL]! * t * t;
      out.pos[i * 3 + 2] = f[o + Z]! + f[o + VZ]! * t;
      for (let c = 0; c < 3; c++) {
        out.dir[i * 3 + c] = f[o + DX + c]!;
        out.rgb[i * 3 + c] = f[o + R + c]!;
      }
      // Smoke eases in, light starts at full, and both fade out; a decal stays until its slot is reused.
      const mode = f[o + MODE]!, fade = mode === Mode.Decal ? 1 : (mode === Mode.Smoke ? Math.min(1, k * 6) : 1) * (1 - k) * (1 - k * 0.3);
      out.data[i * 4] = f[o + S0]! + (f[o + S1]! - f[o + S0]!) * Math.sqrt(k);
      out.data[i * 4 + 1] = f[o + A]! * fade;
      out.data[i * 4 + 2] = f[o + MODE]!;
      out.data[i * 4 + 3] = k;
    }
  }
}
