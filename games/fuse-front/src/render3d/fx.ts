/**
 * Combat effects as numbers, without three.js: engine events become cues (`cuesOf`), cues become particles in a fixed
 * pool (`emit`), and the pool writes each frame's live particles into instance arrays (`Particles.render`). Particles
 * move on closed-form paths from their birth, so nothing integrates or allocates per frame. Presentation only:
 * wall-clock milliseconds, never the simulation's state.
 */
import {
  SUB,
  TILE_PX,
  type CombatEvent,
  type Mark,
  type UnitKind,
} from "../engine/view.js";

import { Mode, type Rgb, type Particles } from "./particle-pool.js";
export {
  Mode,
  Particles,
  additive,
  Frame,
  type Spawn,
} from "./particle-pool.js";

const TILE = SUB * TILE_PX;

/** One effect an event starts, in tiles. */
export interface Cue {
  // prettier-ignore
  kind: "tracer" | "shell" | "flame" | "boom" | "shockwave" | "rally" | "ironHide" | "drop" | "levelUp" | "respawn"
    | "snipe" | "cloak" | "mine" | "mineBlast" | "hijack" | "repair" | "turretDrop" | "fortify" | "overclock" | "dash"
    | "flare" | "blitz";
  x: number;
  z: number;
  /** The far end of a shot or beam (DASH's start). */
  x2: number;
  z2: number;
  /** Explosion or spell radius in tiles; a hero's shot is 1.5. */
  size: number;
  team: number;
}

/** What `cuesOf` asks of the scene: who fired, where buildings and heroes stand. */
export interface CueContext {
  kindOf(unit: number): UnitKind | undefined;
  teamOf(mark: Mark): number;
  site(building: number): { x: number; z: number } | undefined;
  heroAt(seat: number): { x: number; z: number; team: number } | undefined;
  /** The centres of a team's standing factories, for OVERCLOCK. */
  factories(team: number): { x: number; z: number }[];
}

type Point = readonly [x: number, z: number];
function makeCue(
  kind: Cue["kind"],
  at: Point,
  size = 1,
  team = -1,
  to: Point = at,
): Cue {
  return { kind, x: at[0], z: at[1], x2: to[0], z2: to[1], size, team };
}
function castCues(
  event: Extract<CombatEvent, { type: "cast" }>,
  ctx: CueContext,
  at: Point,
): Cue[] {
  // Self spells play on the caster, beams run from the caster to what they touched, the rest play where they land.
  const e = event.effect,
    team = ctx.heroAt(event.seat)?.team ?? -1,
    to = [event.toX / TILE, event.toY / TILE] as const;
  if (e === "overclock")
    return ctx.factories(team).map((f) => makeCue(e, [f.x, f.z], 1, team));
  if (
    e === "shockwave" ||
    e === "rally" ||
    e === "ironHide" ||
    e === "cloak" ||
    e === "blitz"
  )
    return [makeCue(e, at, 3, team)];
  if (e === "snipe" || e === "hijack" || e === "repair" || e === "dash")
    return [makeCue(e, at, 1, team, to)];
  if (e === "spotter") return [];
  return [
    makeCue(
      e === "orbitalDrop" ? "drop" : e === "stickyMine" ? "mine" : e,
      to,
      3,
      team,
    ),
  ];
}

function shotCue(
  event: Extract<CombatEvent, { type: "shot" }>,
  ctx: CueContext,
): Cue[] {
  const { from, to } = event,
    kind = from.of === "unit" ? ctx.kindOf(from.id) : undefined;
  const shape =
    kind === "torch"
      ? "flame"
      : kind === "lightTank" || from.of === "building"
        ? "shell"
        : "tracer";
  return [
    makeCue(
      shape,
      [from.x / TILE, from.y / TILE],
      from.of === "hero" ? 1.5 : 1,
      ctx.teamOf(from),
      [to.x / TILE, to.y / TILE],
    ),
  ];
}

/** The cues one (deduplicated) engine event starts: a torch's shot is a flame, a tank's or a building's a shell. */
export function cuesOf(event: CombatEvent, ctx: CueContext): Cue[] {
  const at =
    "x" in event
      ? ([event.x / TILE, event.y / TILE] as const)
      : ([0, 0] as const);
  switch (event.type) {
    case "shot":
      return shotCue(event, ctx);
    case "death":
      return [makeCue("boom", at, event.kind === "lightTank" ? 1 : 0.55)];
    case "heroDeath":
      return [makeCue("boom", at, 1.1)];
    case "destroyed": {
      const foot = ctx.site(event.building);
      return foot ? [makeCue("boom", [foot.x, foot.z], 1.8)] : [];
    }
    case "respawn":
      return [makeCue("respawn", at)];
    case "levelUp": {
      const hero = ctx.heroAt(event.seat);
      return hero ? [makeCue("levelUp", [hero.x, hero.z], 1, hero.team)] : [];
    }
    case "cast":
      return castCues(event, ctx, at);
    case "mine":
      return [makeCue("mineBlast", at, 0.8)];
    default:
      return [];
  }
}

/** Linear HDR colours: above 1 they bloom. */
// prettier-ignore
const C = {
  fire: [3.6, 1.5, 0.4], flash: [4.5, 3, 1.5], spark: [5, 3, 1], smoke: [0.16, 0.14, 0.13], dust: [0.62, 0.5, 0.36],
  debris: [0.08, 0.07, 0.06], scorch: [0.03, 0.025, 0.02], gold: [7, 5.2, 1.4], heal: [1.6, 6, 1.2],
  shield: [1.4, 3.6, 7], drop: [8, 3, 1.4], beam: [5, 7, 9], snipe: [9, 2.4, 1.6], cloak: [1.2, 2.8, 4.4],
  hijack: [4.4, 1.2, 6.5], dash: [1.6, 4.2, 6.5], flare: [9, 1.8, 1], ember: [6, 2.4, 0.5],
} as const satisfies Record<string, Rgb>;
const TEAM_GLOW: readonly Rgb[] = [[3.2, 1, 0.5], [0.6, 1.3, 3.6]]; // prettier-ignore
const FULL_TURN = 6.28;

interface Aura {
  rgb: Rgb;
  rings: readonly { radius: number; delay?: number }[];
  scaleRings?: boolean;
  rise: number;
  flash?: { height: number; power: number; life: number };
}

/** Ground rings and rising motes that mark buffs and rank changes. */
const AURAS: Record<
  "rally" | "fortify" | "blitz" | "ironHide" | "levelUp",
  Aura
> = {
  rally: {
    rgb: C.heal,
    scaleRings: true,
    rise: 16,
    rings: [{ radius: 1 }, { radius: 0.7, delay: 220 }],
  },
  fortify: {
    rgb: C.shield,
    scaleRings: true,
    rise: 20,
    rings: [{ radius: 1 }, { radius: 0.6, delay: 200 }],
    flash: { height: 1.5, power: 4, life: 500 },
  },
  blitz: {
    rgb: C.dash,
    rise: 14,
    rings: [{ radius: 2.5 }, { radius: 1.6, delay: 150 }],
  },
  ironHide: { rgb: C.shield, rise: 10, rings: [{ radius: 1.2 }] },
  levelUp: {
    rgb: C.gold,
    rise: 22,
    rings: [{ radius: 1.2 }, { radius: 0.8, delay: 160 }],
  },
};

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

// prettier-ignore
function emission(cue: Cue, now: number, ground: GroundAt, pool: Particles, scorch: Particles, rand: () => number) {
  const flashes: Flash[] = [];
  const r = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const y0 = ground(cue.x, cue.z);
  const glow = (x: number, y: number, z: number, size: number, grow: number, life: number, rgb: Rgb, born = now) =>
    pool.spawn({ x, y, z, born, life, size, grow, rgb, alpha: 1, mode: Mode.Glow });
  const blast = (x: number, z: number, size: number, born: number) => {
    const g = ground(x, z), y = g + 0.15 * size;
    flashes.push({ x, y: y + 0.6, z, power: 6 * size, life: 320 });
    for (let i = 0; i < 9; i++)
      pool.spawn({ x, y: y + r(0, 0.3) * size, z, vx: r(-1, 1) * size, vy: r(0.3, 1.6) * size, vz: r(-1, 1) * size,
        born, life: r(260, 460), size: 0.25 * size, grow: r(0.7, 1.1) * size, rgb: C.fire, alpha: 1, mode: Mode.Glow });
    glow(x, y + 0.2, z, 0.4 * size, 1.0 * size, 140, C.flash, born);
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
  const ring = (rgb: Rgb, radius: number, born = now, life = 520, x = cue.x, z = cue.z) =>
    pool.spawn({ x, y: ground(x, z) + 0.08, z, born, life, size: 0.3, grow: radius, rgb, alpha: 1, mode: Mode.Ring });
  const rise = (rgb: Rgb, n: number, x = cue.x, z = cue.z) => {
    for (let i = 0; i < n; i++) {
      const a = r(0, FULL_TURN), d = r(0.1, 0.6);
      pool.spawn({ x: x + Math.cos(a) * d, y: ground(x, z) + r(0, 0.4), z: z + Math.sin(a) * d, vy: r(1, 2.4),
        born: now + r(0, 300), life: r(500, 900), size: 0.09, grow: 0.02, rgb, alpha: 1, mode: Mode.Glow });
    }
  };
  const beam = (rgb: Rgb, width: number, life: number) =>
    pool.spawn({ x: cue.x, y: y0 + 18, z: cue.z, born: now, life, size: width, grow: width * 0.3, rgb, alpha: 1,
      mode: Mode.Streak, dy: -18 });
  /** A still streak from the caster (chest high) to the far end, and the far end's height. */
  const line = (rgb: Rgb, width: number, life: number, lift = 0.7, born = now) => {
    const ay = y0 + lift, by = ground(cue.x2, cue.z2) + 0.4;
    pool.spawn({ x: cue.x, y: ay, z: cue.z, born, life, size: width, grow: width * 0.4, rgb, alpha: 1, mode: Mode.Streak,
      dx: cue.x2 - cue.x, dy: by - ay, dz: cue.z2 - cue.z });
    return by;
  };
  const sparks = (x: number, y: number, z: number, rgb: Rgb, n: number, up = 3, born = now) => {
    for (let i = 0; i < n; i++)
      pool.spawn({ x, y, z, vx: r(-2, 2), vy: r(0.5, up), vz: r(-2, 2), fall: 12, born, life: r(160, 340), size: 0.05,
        grow: 0.01, rgb, alpha: 1, mode: Mode.Glow });
  };
  const puffs = (x: number, y: number, z: number, n: number, rgb: Rgb, vy = 0.6, size = 0.25, born = now) => {
    for (let i = 0; i < n; i++)
      pool.spawn({ x: x + r(-0.15, 0.15), y, z: z + r(-0.15, 0.15), vx: r(-0.3, 0.3), vy: r(0.5, 1.5) * vy, vz: r(-0.3, 0.3),
        born: born + i * 60, life: r(900, 1600), size, grow: size * 3, rgb, alpha: 0.6, mode: Mode.Smoke });
  };
  return { cue, now, ground, pool, flashes, r, y0, glow, blast, ring, rise, beam, line, sparks, puffs };
}

type Emission = ReturnType<typeof emission>;

function emitShot({
  cue,
  now,
  ground,
  pool,
  flashes,
  r,
  glow,
}: Emission): Flash[] {
  const shell = cue.kind === "shell",
    ax = cue.x,
    az = cue.z,
    ay = ground(ax, az) + (shell ? 0.55 : cue.size > 1 ? 0.95 : 0.5);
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
  glow(mx, ay, mz, 0.18 * cue.size, shell ? 0.7 : 0.4 * cue.size, 70, C.flash);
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
    glow(bx, by, bz, 0.3, 0.9, 160, C.fire, hit);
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

function emitSpell(
  kind: SpellCue,
  {
    cue,
    now,
    ground,
    pool,
    flashes,
    y0,
    glow,
    blast,
    ring,
    rise,
    beam,
    line,
    sparks,
    puffs,
  }: Emission,
): Flash[] {
  switch (kind) {
    case "snipe": {
      // A hot line that hangs a moment, smoke along it, and a spray of sparks where it hits.
      const by = line(C.snipe, 0.03, 300, 0.95);
      for (let i = 1; i <= 4; i++)
        puffs(
          cue.x + ((cue.x2 - cue.x) * i) / 5,
          y0 + 0.95 + ((by - y0 - 0.95) * i) / 5,
          cue.z + ((cue.z2 - cue.z) * i) / 5,
          1,
          C.smoke,
          0.2,
          0.06,
        );
      glow(cue.x2, by, cue.z2, 0.2, 0.9, 180, C.snipe);
      sparks(cue.x2, by, cue.z2, C.spark, 12, 4);
      flashes.push(
        { x: cue.x, y: y0 + 1, z: cue.z, power: 3, life: 120 },
        { x: cue.x2, y: by + 0.3, z: cue.z2, power: 4, life: 220 },
      );
      return flashes;
    }
    case "cloak":
      ring(C.cloak, 1.1);
      rise(C.cloak, 16);
      puffs(cue.x, y0 + 0.2, cue.z, 4, C.cloak, 0.3, 0.15);
      return flashes;
    case "mine":
      ring(C.flare, 0.5);
      glow(cue.x, y0 + 0.1, cue.z, 0.15, 0.3, 300, C.flare);
      puffs(cue.x, y0 + 0.05, cue.z, 2, C.dust, 0.3, 0.12);
      return flashes;
    case "mineBlast":
      blast(cue.x, cue.z, cue.size, now);
      ring(C.flare, 1.6);
      return flashes;
    case "hijack": {
      // Two pulses of a violet beam, then the tank crackles as it changes sides.
      line(C.hijack, 0.06, 420);
      const by = line(C.hijack, 0.03, 300, 0.7, now + 260);
      ring(C.hijack, 1, now + 300, 600, cue.x2, cue.z2);
      rise(C.hijack, 14, cue.x2, cue.z2);
      sparks(cue.x2, by, cue.z2, C.hijack, 10, 3, now + 300);
      flashes.push({ x: cue.x2, y: by + 0.4, z: cue.z2, power: 4, life: 600 });
      return flashes;
    }
    case "repair":
      line(C.heal, 0.04, 480);
      ring(C.heal, 0.8, now + 120, 520, cue.x2, cue.z2);
      rise(C.heal, 16, cue.x2, cue.z2);
      sparks(cue.x2, ground(cue.x2, cue.z2) + 0.4, cue.z2, C.spark, 6, 2);
      return flashes;
    case "turretDrop":
      // A short supply beam, then the sentry lands in a puff of dust.
      beam(C.beam, 0.22, 320);
      ring(C.dust, 1, now + 260, 500);
      puffs(cue.x, y0 + 0.05, cue.z, 6, C.dust, 0.4, 0.2, now + 260);
      sparks(cue.x, y0 + 0.1, cue.z, C.spark, 8, 2, now + 260);
      flashes.push({ x: cue.x, y: y0 + 1, z: cue.z, power: 4, life: 300 });
      return flashes;
    case "overclock": {
      // The factory runs hot: an orange ring at its walls, embers and a burst of black smoke from the chimney.
      ring(C.ember, 1.6, now, 900);
      rise(C.ember, 16);
      const cx = cue.x + 0.6,
        cy = y0 + 1.5,
        cz = cue.z - 0.5;
      puffs(cx, cy, cz, 8, C.smoke, 1.4, 0.2);
      sparks(cx, cy, cz, C.ember, 10, 5);
      flashes.push({ x: cue.x, y: y0 + 1.2, z: cue.z, power: 5, life: 900 });
      return flashes;
    }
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
          1,
          C.dust,
          0.3,
          0.12,
          now + i * 40,
        );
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
      glow(cue.x, y0 + 2.5, cue.z, 0.4, 0.25, 2600, C.flare, now + 500);
      ring(C.flare, 1, now + 500);
      flashes.push({ x: cue.x, y: y0 + 2.4, z: cue.z, power: 7, life: 3000 });
      return flashes;
    case "drop":
      beam(C.drop, 0.5, 520);
      ring(C.drop, cue.size, now + 300);
      blast(cue.x, cue.z, 1.5, now + 300);
      return flashes;
    case "respawn":
      beam(C.beam, 0.3, 600);
      ring(C.beam, 1.4);
      return flashes;
  }
}

/**
 * Spawns a cue's particles at `now` into `pool`, and its lasting scorch decals into `scorch`. `rand` gives [0, 1)
 * (presentation only, so `Math.random` serves; tests pass a seeded one). Returns the light flashes the cue wants.
 */
export function emit(
  cue: Cue,
  now: number,
  ground: GroundAt,
  pool: Particles,
  scorch: Particles,
  rand: () => number,
): Flash[] {
  const fx = emission(cue, now, ground, pool, scorch, rand);
  const { flashes, blast, ring, y0 } = fx;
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
      blast(cue.x, cue.z, cue.size, now);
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

/** Renderer quality: `high` adds ambient occlusion, bloom, grading and antialiasing passes; `low` draws directly. */
export type Quality = "low" | "high";

/** `?quality=low|high` from a query string, else undefined (automatic). */
export function qualityParam(search: string): Quality | undefined {
  const q = new URLSearchParams(search).get("quality");
  return q === "low" || q === "high" ? q : undefined;
}

/** Whether a WebGL renderer string names a software rasteriser (SwiftShader, llvmpipe), where `high` cannot keep up. */
export function softwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software/i.test(name);
}

/** The longest frame the governor counts as it is; longer ones count as this long. */
const LONG_FRAME = 250;

/**
 * Picks the quality: a forced one stays; otherwise it starts at `start` (high unless the device renders in software)
 * and drops to low for good once frames average slower than `budget` ms over `window` frames after a warm-up of
 * `warmup` frames or 3 s. A window already over budget decides early, so a device at a frame a second drops in
 * about 25 frames rather than never (long frames used to be skipped as hidden-tab gaps). A lone long frame (a hidden tab coming back) doesn't count; a run of them counts, each
 * as 250 ms.
 */
export class QualityGovernor {
  level: Quality;
  private sum = 0;
  private n = 0;
  private seen = 0;
  private warmed = 0;
  private long = false;
  constructor(
    readonly forced?: Quality,
    readonly budget = 34,
    readonly window = 90,
    readonly warmup = 30,
    start: Quality = "high",
  ) {
    this.level = forced ?? start;
  }
  /** Records one frame's milliseconds; true when the level changed. */
  sample(ms: number): boolean {
    if (this.forced || this.level === "low" || !(ms > 0)) return false;
    const long = ms > LONG_FRAME,
      lone = long && !this.long;
    this.long = long;
    if (lone) return false;
    ms = Math.min(ms, LONG_FRAME);
    this.warmed += ms;
    if (++this.seen <= this.warmup && this.warmed < 3000) return false;
    this.sum += ms;
    const over = this.sum > this.budget * this.window;
    if (++this.n < this.window && !over) return false;
    const slow = over || this.sum / this.n > this.budget;
    this.sum = this.n = 0;
    if (slow) this.level = "low";
    return slow;
  }
}
