/**
 * Combat effects as numbers, without three.js: engine events become cues (`cuesOf`), cues become particles in a fixed
 * pool (`emit`), and the pool writes each frame's live particles into instance arrays (`Particles.render`). Particles
 * move on closed-form paths from their birth, so nothing integrates or allocates per frame. Presentation only:
 * wall-clock milliseconds, never the simulation's state.
 */
import { travels, type TargetSpell, type Cue } from "./combat-cues.js";
export { cuesOf, type Cue, type CueContext } from "./combat-cues.js";
export {
  qualityParam,
  softwareRenderer,
  QualityGovernor,
  type Quality,
} from "./quality.js";
import { Mode, type Rgb, type Particles } from "./particle-pool.js";
export {
  Mode,
  Particles,
  additive,
  Frame,
  type Spawn,
} from "./particle-pool.js";

import {
  AURAS,
  beams,
  bursts,
  colors as C,
  clouds,
  TEAM_GLOW,
  type Sparks,
  type Smoke,
  type Streak,
} from "./effect-presets.js";

const FULL_TURN = 6.28;

/** The ground's height under a point, in tiles. */
export type GroundAt = (x: number, z: number) => number;
/** A light flash a cue asks for: where, how bright and for how long (ms). */
export interface Flash {
  x: number;
  y: number;
  z: number;
  power: number;
  life: number;
}

interface Layers {
  readonly pool: Particles;
  readonly scorch: Particles;
}

type Anchor = "origin" | "target";
const anchorX = (cue: Cue, at: Anchor) => (at === "target" ? cue.x2 : cue.x);
const anchorZ = (cue: Cue, at: Anchor) => (at === "target" ? cue.z2 : cue.z);

// prettier-ignore
function emission(cue: Cue, now: number, ground: GroundAt, { pool, scorch }: Layers, rand: () => number) {
  const flashes: Flash[] = [];
  const r = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const y0 = ground(cue.x, cue.z);
  const blast = (size = cue.size, born = now) => {
    const { x, z } = cue;
    const g = ground(x, z), y = g + 0.15 * size;
    flashes.push({ x, y: y + 0.6, z, power: 6 * size, life: 320 });
    for (let i = 0; i < 9; i++)
      pool.spawn({ x, y: y + r(0, 0.3) * size, z, vx: r(-1, 1) * size, vy: r(0.3, 1.6) * size, vz: r(-1, 1) * size,
        born, life: r(260, 460), size: 0.25 * size, grow: r(0.7, 1.1) * size, rgb: C.fire, alpha: 1, mode: Mode.Glow });
    pool.spawn({ x, y: y + 0.2, z, size: 0.4 * size, grow: 1.0 * size, life: 140, rgb: C.flash, born, alpha: 1, mode: Mode.Glow });
    pool.spawn({ x, y: g + 0.06, z, born, life: 380, size: 0.2, grow: 2.4 * size, rgb: C.dust, alpha: 0.9, mode: Mode.Ring });
    for (let i = 0; i < 10; i++)
      pool.spawn({ x, y, z, vx: r(-3, 3) * size, vy: r(2, 5) * size, vz: r(-3, 3) * size, fall: 14, born,
        life: r(500, 900), size: r(0.05, 0.12), rgb: C.debris, alpha: 1, mode: Mode.Smoke });
    for (let i = 0; i < 6; i++)
      pool.spawn({ x: x + r(-0.2, 0.2), y, z: z + r(-0.2, 0.2), vx: r(0.05, 0.3), vy: r(0.5, 0.9), vz: r(-0.1, 0.1),
        born: born + 80 + i * 140, life: r(2200, 3600), size: 0.35 * size, grow: r(1.2, 1.8) * size, rgb: C.smoke,
        alpha: 0.7, mode: Mode.Smoke });
    scorch.spawn({ x, y: g + 0.05, z, born, life: 1e12, size: 1.3 * size, rgb: C.scorch, alpha: 0.6, mode: Mode.Decal });
  };
  const ring = (rgb: Rgb, radius: number, born = now, life = 520, at: Anchor = "origin") => {
    const x = anchorX(cue, at), z = anchorZ(cue, at);
    pool.spawn({ x, y: ground(x, z) + 0.08, z, born, life, size: 0.3, grow: radius, rgb, alpha: 1, mode: Mode.Ring });
  };
  const rise = (rgb: Rgb, n: number, at: Anchor = "origin") => {
    const x = anchorX(cue, at), z = anchorZ(cue, at);
    for (let i = 0; i < n; i++) {
      const a = r(0, FULL_TURN), d = r(0.1, 0.6);
      pool.spawn({ x: x + Math.cos(a) * d, y: ground(x, z) + r(0, 0.4), z: z + Math.sin(a) * d, vy: r(1, 2.4),
        born: now + r(0, 300), life: r(500, 900), size: 0.09, grow: 0.02, rgb, alpha: 1, mode: Mode.Glow });
    }
  };
  const beam = ({ rgb, width, life }: Streak) =>
    pool.spawn({ x: cue.x, y: y0 + 18, z: cue.z, born: now, life, size: width, grow: width * 0.3, rgb, alpha: 1,
      mode: Mode.Streak, dy: -18 });
  /** A still streak from the caster (chest high) to the far end, and the far end's height. */
  const line = ({ rgb, width, life, lift = 0.7 }: Streak, born = now) => {
    const ay = y0 + lift, by = ground(cue.x2, cue.z2) + 0.4;
    pool.spawn({ x: cue.x, y: ay, z: cue.z, born, life, size: width, grow: width * 0.4, rgb, alpha: 1, mode: Mode.Streak,
      dx: cue.x2 - cue.x, dy: by - ay, dz: cue.z2 - cue.z });
    return by;
  };
  const sparks = (x: number, y: number, z: number, { rgb, count: n, speed: up }: Sparks, born = now) => {
    for (let i = 0; i < n; i++)
      pool.spawn({ x, y, z, vx: r(-2, 2), vy: r(0.5, up), vz: r(-2, 2), fall: 12, born, life: r(160, 340), size: 0.05,
        grow: 0.01, rgb, alpha: 1, mode: Mode.Glow });
  };
  const puffs = (x: number, y: number, z: number, { count: n, rgb, speed: vy, size }: Smoke, born = now) => {
    for (let i = 0; i < n; i++)
      pool.spawn({ x: x + r(-0.15, 0.15), y, z: z + r(-0.15, 0.15), vx: r(-0.3, 0.3), vy: r(0.5, 1.5) * vy, vz: r(-0.3, 0.3),
        born: born + i * 60, life: r(900, 1600), size, grow: size * 3, rgb, alpha: 0.6, mode: Mode.Smoke });
  };
  return { cue, now, ground, pool, flashes, r, y0, blast, ring, rise, beam, line, sparks, puffs };
}

type Emission = ReturnType<typeof emission>;

function muzzleHeight(cue: Cue) {
  return cue.kind === "shell" ? 0.55 : cue.size > 1 ? 0.95 : 0.5;
}

function emitShot({ cue, now, ground, pool, flashes, r }: Emission): Flash[] {
  const shell = cue.kind === "shell",
    ax = cue.x,
    az = cue.z,
    ay = ground(ax, az) + muzzleHeight(cue);
  const bx = cue.x2,
    bz = cue.z2,
    by = ground(bx, bz) + 0.4;
  const dx = bx - ax,
    dy = by - ay,
    dz = bz - az,
    len = Math.hypot(dx, dz) || 1;
  const mx = ax + (dx / len) * 0.35,
    mz = az + (dz / len) * 0.35;
  flashes.push({
    x: mx,
    y: ay,
    z: mz,
    power: shell ? 4 : 1.5 * cue.size,
    life: 90,
  });
  if (cue.kind === "flame") {
    for (let i = 0; i < 12; i++) {
      const k = r(0.7, 1.15),
        t = r(0.18, 0.28);
      pool.spawn({
        x: mx,
        y: ay,
        z: mz,
        vx: (dx * k) / t,
        vy: (dy * k) / t + 0.6,
        vz: (dz * k) / t,
        born: now + i * 12,
        life: t * 1000,
        size: 0.08,
        grow: r(0.35, 0.55),
        rgb: C.fire,
        alpha: 1,
        mode: Mode.Glow,
      });
    }
    return flashes;
  }
  pool.spawn({
    x: mx,
    y: ay,
    z: mz,
    size: 0.18 * cue.size,
    grow: shell ? 0.7 : 0.4 * cue.size,
    life: 70,
    rgb: C.flash,
    born: now,
    alpha: 1,
    mode: Mode.Glow,
  });
  let hit = now;
  if (shell) {
    // An arc at 18 tiles a second, with a trail of smoke puffs left where the shell has been.
    const t = Math.max(0.08, len / 18),
      fall = 10,
      vy = dy / t + 0.5 * fall * t;
    hit = now + t * 1000;
    pool.spawn({
      x: mx,
      y: ay,
      z: mz,
      vx: dx / t,
      vy,
      vz: dz / t,
      fall,
      born: now,
      life: t * 1000,
      size: 0.12,
      rgb: C.spark,
      alpha: 1,
      mode: Mode.Glow,
    });
    for (let i = 1; i <= 5; i++) {
      const s = (t * i) / 6;
      pool.spawn({
        x: mx + (dx * i) / 6,
        y: ay + vy * s - 0.5 * fall * s * s,
        z: mz + (dz * i) / 6,
        vy: 0.25,
        born: now + s * 1000,
        life: 600,
        size: 0.08,
        grow: 0.3,
        rgb: C.smoke,
        alpha: 0.5,
        mode: Mode.Smoke,
      });
    }
    pool.spawn({
      x: bx,
      y: by,
      z: bz,
      size: 0.3,
      grow: 0.9,
      life: 160,
      rgb: C.fire,
      born: hit,
      alpha: 1,
      mode: Mode.Glow,
    });
  } else
    // A streak two fifths of the shot long, running from the muzzle to the target.
    pool.spawn({
      x: mx,
      y: ay,
      z: mz,
      vx: (bx - mx) / 0.2,
      vy: dy / 0.2,
      vz: (bz - mz) / 0.2,
      born: now,
      life: 120,
      size: 0.04 * cue.size,
      rgb: TEAM_GLOW[cue.team] ?? C.spark,
      alpha: 1,
      mode: Mode.Streak,
      dx: (bx - mx) * 0.4,
      dy: dy * 0.4,
      dz: (bz - mz) * 0.4,
    });
  for (let i = 0; i < 5; i++)
    pool.spawn({
      x: bx,
      y: by,
      z: bz,
      vx: r(-2, 2),
      vy: r(0.5, 3),
      vz: r(-2, 2),
      fall: 12,
      born: hit,
      life: r(160, 300),
      size: 0.05,
      grow: 0.01,
      rgb: C.spark,
      alpha: 1,
      mode: Mode.Glow,
    });
  pool.spawn({
    x: bx,
    y: ground(bx, bz) + 0.1,
    z: bz,
    vy: 0.3,
    born: hit,
    life: 700,
    size: 0.12,
    grow: 0.5,
    rgb: C.dust,
    alpha: 0.45,
    mode: Mode.Smoke,
  });
  return flashes;
}

function emitAura(
  kind: keyof typeof AURAS,
  { cue, now, flashes, y0, ring, rise }: Emission,
): Flash[] {
  const aura = AURAS[kind],
    scale = aura.scaleRings ? cue.size : 1;
  for (const { radius, delay } of aura.rings)
    ring(aura.rgb, scale * radius, delay === undefined ? now : now + delay);
  rise(aura.rgb, aura.rise);
  if (aura.flash) {
    const { height, power, life } = aura.flash;
    flashes.push({ x: cue.x, y: y0 + height, z: cue.z, power, life });
  }
  return flashes;
}

type SpellCue = Exclude<
  Cue["kind"],
  keyof typeof AURAS | "boom" | "shockwave" | "tracer" | "shell" | "flame"
>;

function emitTargetSpell(
  kind: TargetSpell,
  {
    cue,
    now,
    ground,
    pool,
    flashes,
    y0,
    ring,
    rise,
    line,
    sparks,
    puffs,
  }: Emission,
): Flash[] {
  switch (kind) {
    case "snipe": {
      // A hot line that hangs a moment, smoke along it, and a spray of sparks where it hits.
      const by = line(beams.snipe);
      for (let i = 1; i <= 4; i++)
        puffs(
          cue.x + ((cue.x2 - cue.x) * i) / 5,
          y0 + 0.95 + ((by - y0 - 0.95) * i) / 5,
          cue.z + ((cue.z2 - cue.z) * i) / 5,
          clouds.snipe,
        );
      pool.spawn({
        x: cue.x2,
        y: by,
        z: cue.z2,
        size: 0.2,
        grow: 0.9,
        life: 180,
        rgb: C.snipe,
        born: now,
        alpha: 1,
        mode: Mode.Glow,
      });
      sparks(cue.x2, by, cue.z2, bursts.snipe);
      flashes.push(
        { x: cue.x, y: y0 + 1, z: cue.z, power: 3, life: 120 },
        { x: cue.x2, y: by + 0.3, z: cue.z2, power: 4, life: 220 },
      );
      return flashes;
    }
    case "hijack": {
      // Two pulses of a violet beam, then the tank crackles as it changes sides.
      line(beams.hijack);
      const by = line(beams.pulse, now + 260);
      ring(C.hijack, 1, now + 300, 600, "target");
      rise(C.hijack, 14, "target");
      sparks(cue.x2, by, cue.z2, bursts.hijack, now + 300);
      flashes.push({ x: cue.x2, y: by + 0.4, z: cue.z2, power: 4, life: 600 });
      return flashes;
    }
    case "repair":
      line(beams.repair);
      ring(C.heal, 0.8, now + 120, 520, "target");
      rise(C.heal, 16, "target");
      sparks(cue.x2, ground(cue.x2, cue.z2) + 0.4, cue.z2, bursts.repair);
      return flashes;
    case "dash": {
      // A speed streak from where Tally started to where it stopped, kicked-up dust along it.
      pool.spawn({
        x: cue.x2,
        y: y0 + 0.45,
        z: cue.z2,
        born: now,
        life: 260,
        size: 0.14,
        grow: 0.02,
        rgb: C.dash,
        alpha: 1,
        mode: Mode.Streak,
        dx: cue.x - cue.x2,
        dz: cue.z - cue.z2,
      });
      for (let i = 0; i < 5; i++)
        puffs(
          cue.x2 + ((cue.x - cue.x2) * i) / 4,
          y0 + 0.05,
          cue.z2 + ((cue.z - cue.z2) * i) / 4,
          clouds.dash,
          now + i * 40,
        );
      return flashes;
    }
  }
}

function emitSpell(kind: SpellCue, fx: Emission): Flash[] {
  if (travels(kind)) return emitTargetSpell(kind, fx);
  const {
    cue,
    now,
    pool,
    flashes,
    y0,
    blast,
    ring,
    rise,
    beam,
    sparks,
    puffs,
  } = fx;
  switch (kind) {
    case "cloak":
      ring(C.cloak, 1.1);
      rise(C.cloak, 16);
      puffs(cue.x, y0 + 0.2, cue.z, clouds.cloak);
      return flashes;
    case "mine":
      ring(C.flare, 0.5);
      pool.spawn({
        x: cue.x,
        y: y0 + 0.1,
        z: cue.z,
        size: 0.15,
        grow: 0.3,
        life: 300,
        rgb: C.flare,
        born: now,
        alpha: 1,
        mode: Mode.Glow,
      });
      puffs(cue.x, y0 + 0.05, cue.z, clouds.mine);
      return flashes;
    case "mineBlast":
      blast();
      ring(C.flare, 1.6);
      return flashes;
    case "turretDrop":
      // A short supply beam, then the sentry lands in a puff of dust.
      beam(beams.sentry);
      ring(C.dust, 1, now + 260, 500);
      puffs(cue.x, y0 + 0.05, cue.z, clouds.sentry, now + 260);
      sparks(cue.x, y0 + 0.1, cue.z, bursts.sentry, now + 260);
      flashes.push({ x: cue.x, y: y0 + 1, z: cue.z, power: 4, life: 300 });
      return flashes;
    case "overclock": {
      // The factory runs hot: an orange ring at its walls, embers and a burst of black smoke from the chimney.
      ring(C.ember, 1.6, now, 900);
      rise(C.ember, 16);
      const cx = cue.x + 0.6,
        cy = y0 + 1.5,
        cz = cue.z - 0.5;
      puffs(cx, cy, cz, clouds.chimney);
      sparks(cx, cy, cz, bursts.chimney);
      flashes.push({ x: cue.x, y: y0 + 1.2, z: cue.z, power: 5, life: 900 });
      return flashes;
    }
    case "flare":
      // A flare arcs up over the tile and hangs there, burning red; the beacon on the ground is drawn while it lasts.
      pool.spawn({
        x: cue.x,
        y: y0 + 0.2,
        z: cue.z,
        vy: 5,
        born: now,
        life: 500,
        size: 0.12,
        rgb: C.flare,
        alpha: 1,
        mode: Mode.Glow,
      });
      pool.spawn({
        x: cue.x,
        y: y0 + 2.5,
        z: cue.z,
        size: 0.4,
        grow: 0.25,
        life: 2600,
        rgb: C.flare,
        born: now + 500,
        alpha: 1,
        mode: Mode.Glow,
      });
      ring(C.flare, 1, now + 500);
      flashes.push({ x: cue.x, y: y0 + 2.4, z: cue.z, power: 7, life: 3000 });
      return flashes;
    case "drop":
      beam(beams.supply);
      ring(C.drop, cue.size, now + 300);
      blast(1.5, now + 300);
      return flashes;
    case "respawn":
      beam(beams.respawn);
      ring(C.beam, 1.4);
      return flashes;
  }
}

/**
 * Spawns particles and lasting scorch decals into separate layers. `rand` gives [0, 1)
 * (presentation only, so `Math.random` serves; tests pass a seeded one). Returns the light flashes the cue wants.
 */
export function emit(
  cue: Cue,
  now: number,
  ground: GroundAt,
  layers: Layers,
  rand: () => number,
): Flash[] {
  const fx = emission(cue, now, ground, layers, rand);
  const { flashes, blast, ring, y0, pool } = fx;
  switch (cue.kind) {
    case "tracer":
    case "shell":
    case "flame":
      return emitShot(fx);
    case "rally":
    case "fortify":
    case "blitz":
    case "ironHide":
    case "levelUp":
      return emitAura(cue.kind, fx);
    case "boom":
      blast();
      return flashes;
    case "shockwave":
      ring(C.gold, cue.size);
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * FULL_TURN;
        pool.spawn({
          x: cue.x,
          y: y0 + 0.15,
          z: cue.z,
          vx: Math.cos(a) * 6,
          vy: 0.4,
          vz: Math.sin(a) * 6,
          born: now,
          life: 520,
          size: 0.2,
          grow: 0.8,
          rgb: C.dust,
          alpha: 0.7,
          mode: Mode.Smoke,
        });
      }
      flashes.push({ x: cue.x, y: y0 + 1, z: cue.z, power: 6, life: 300 });
      return flashes;
    default:
      return emitSpell(cue.kind, fx);
  }
}
