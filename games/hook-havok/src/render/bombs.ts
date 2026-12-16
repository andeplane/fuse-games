import Phaser from "phaser";
import { BOMB_VIEW, type WorldView } from "../engine/view.js";
import type { Burst, Cue } from "./feedback.js";
import { paintBomb, paintWindup, paintPreview } from "./bomb-art.js";
import {
  DEBRIS,
  SCORCH,
  paintBlasts,
  paintMarks,
  type Fx,
} from "./blast-art.js";
import { boil } from "./art.js";

/**
 * 11B bomb presentation: bombs, wind-ups, the local arc preview, blasts and
 * scorch marks. Cosmetic history only. Positions, fuses and blasts come from
 * the view; spin, squash, smoke and debris are derived here and never feed
 * back. Reduced motion keeps the bomb, its blink, the red radius ring, the
 * blast flash and the shockwave, and drops spin, squash, smoke, debris and
 * (in juice) shake.
 */
export interface BombKeeper {
  id: string;
  x: number;
  feet: number;
  facing: -1 | 1;
  charge: number;
  color: number;
  alpha: number;
}
export interface BombFrame {
  cues: Cue[];
  /** New blasts for camera juice, with whether they were near the local keeper. */
  bursts: { burst: Burst; color: number; local: boolean }[];
}
export interface Bombs {
  update(
    world: WorldView,
    ms: number,
    reduced: boolean,
    keepers: readonly BombKeeper[],
    color: (owner: string) => number,
    local?: { view: WorldView; aim?: { x: number; y: number } },
  ): BombFrame;
  reset(): void;
  destroy(): void;
}
interface Tracked {
  x: number;
  y: number;
  vy: number;
  at: number;
  spin: number;
  squash: number;
  trail: { x: number; y: number; at: number }[];
}
/** Cluster bomb (11D) orange, for its band of bomblets and their rims. */
const CLUSTER = 0xffa05a;
const TRAIL_MS = 380;

type BombView = WorldView["bombs"][number];
type LocalPreview = Parameters<Bombs["update"]>[5];
interface BombPass extends BombFrame {
  world: WorldView;
  ms: number;
  dt: number;
  reduced: boolean;
  color: (owner: string) => number;
  local: LocalPreview;
}

function createLayers(scene: Phaser.Scene) {
  const scorch = scene.add.graphics().setDepth(3.5),
    smoke = scene.add.graphics().setDepth(12.2),
    body = scene.add.graphics().setDepth(12.6),
    glow = scene.add
      .graphics()
      .setDepth(13.6)
      .setBlendMode(Phaser.BlendModes.ADD);
  const tracked = new Map<number, Tracked>(),
    seenBlasts = new Map<number, number>(),
    blasts: Fx[] = [],
    marks: (Fx & { width: number })[] = [];
  return {
    scorch,
    smoke,
    body,
    glow,
    tracked,
    seenBlasts,
    blasts,
    marks,
    primed: false,
  };
}
type Layers = ReturnType<typeof createLayers>;
const ledgeTop = (world: WorldView, x: number, y: number) =>
  world.platforms.find(
    ([px, py, w]) =>
      x >= px - 6 && x <= px + w + 6 && y >= py - 30 && y <= py + 12,
  );
function track(
  { tracked, primed }: Layers,
  b: BombView,
  { ms, reduced, cues, dt }: BombPass,
  radius: number,
  small: boolean,
) {
  let t = tracked.get(b.id);

  if (!t) {
    t = {
      x: b.x,
      y: b.y,
      vy: b.vy,
      at: ms,
      spin: 0,
      squash: -1,
      trail: [],
    };
    tracked.set(b.id, t);
    // A throw hisses; a split clinks as the bomblets fly apart.
    if (primed) cues.push(small ? "clink" : "hiss");
  }
  if (!reduced) t.spin += (b.vx / radius) * (dt / 1000);
  // A bounce flips a falling bomb upward: squash, and a clink when hard.
  if (t.vy > 120 && b.vy < 0) {
    t.squash = ms;
    if (t.vy > 260 && primed) cues.push("clink");
  }
  t.vy = b.vy;

  return t;
}
function paintTrail(
  { smoke }: Layers,
  t: Tracked,
  b: BombView,
  { ms, reduced }: BombPass,
) {
  if (
    !reduced &&
    Math.hypot(b.vx, b.vy) > 60 &&
    ms - (t.trail[0]?.at ?? 0) > 35
  )
    t.trail.unshift({ x: b.x, y: b.y, at: ms });
  // Newest first, so old puffs and the overflow leave from the end.
  while (
    t.trail.length > 12 ||
    (t.trail.length && ms - t.trail.at(-1)!.at >= TRAIL_MS)
  )
    t.trail.pop();
  t.x = b.x;
  t.y = b.y;
  for (const p of t.trail) {
    const age = (ms - p.at) / TRAIL_MS;
    smoke
      .fillStyle(0xb4bad0, 0.42 * (1 - age))
      .fillCircle(p.x, p.y - age * 12, 3.5 + age * 8);
  }
}
function paintLive(layers: Layers, b: BombView, frame: BombPass) {
  const { body } = layers;
  const { world, ms, reduced, color } = frame;
  const small = b.kind === "bomblet",
    radius = BOMB_VIEW.radius * (small ? 0.6 : 1);
  const t = track(layers, b, frame, radius, small);
  paintTrail(layers, t, b, frame);
  const squash =
    reduced || t.squash < 0 ? 0 : Math.max(0, 1 - (ms - t.squash) / 130);
  // Blink faster over the last half second (a bomblet's last 0.3 s),
  // with the blast area in red. Reduced motion holds a steady red
  // instead of flashing.
  const warn = small ? 18 : 30,
    late = b.fuse <= warn,
    period = late ? Math.max(2, Math.round(b.fuse / 5)) : 12,
    lit = late && (reduced || Math.floor(b.fuse / period) % 2 === 0) ? 1 : 0;
  const tint = small ? CLUSTER : color(b.owner);
  const { fx, fy } = paintBomb(layers, {
    x: b.x,
    y: b.y,
    radius,
    spin: t.spin,
    squash,
    tint,
    lit,
    alpha: 1,
  });
  if (b.kind === "cluster")
    // Three bomblets riding the rim: this one splits when it lands.
    for (let i = 0; i < 3; i++) {
      const a = t.spin + (i * Math.PI * 2) / 3;
      body
        .fillStyle(CLUSTER, 1)
        .fillCircle(
          b.x + Math.cos(a) * (radius + 3),
          b.y + Math.sin(a) * (radius + 3),
          3,
        );
    }

  paintFuse(layers, b, fx, fy, frame);
  if (world.bombMode === "impact")
    body.lineStyle(1.5, 0xffe08a, 0.8).strokeCircle(b.x, b.y, radius + 5);
  if (late) {
    const strength = 1 - b.fuse / warn;
    body
      .lineStyle(2 + strength * 2, 0xff3b30, 0.35 + 0.45 * lit + strength * 0.2)
      .strokeCircle(b.x, b.y, b.blast);
    body
      .fillStyle(0xff3b30, 0.05 + 0.08 * strength)
      .fillCircle(b.x, b.y, b.blast);
  }
}
function paintFuse(
  { glow }: Layers,
  b: BombView,
  fx: number,
  fy: number,
  { ms, reduced }: BombPass,
) {
  const spark = reduced ? 1 : 0.7 + boil(Math.floor(ms / 40), b.id % 97) * 0.3;
  glow.fillStyle(0xffc56b, 0.55).fillCircle(fx, fy, 6 * spark);
  glow.fillStyle(0xffffff, 0.95).fillCircle(fx, fy, 2.2);
  if (!reduced)
    for (let i = 0; i < 3; i++) {
      const a = ms / 60 + i * 2.1 + b.id;
      glow
        .lineStyle(1.5, 0xffe2a0, 0.8)
        .lineBetween(fx, fy, fx + Math.cos(a) * 7, fy + Math.sin(a) * 7 - 2);
    }
}
function recordBlasts(
  { primed, seenBlasts, blasts, marks }: Layers,
  { world, ms, color, cues, bursts, local }: BombPass,
) {
  // New blasts: a flash, a shockwave, debris and a scorch on the ledge.
  for (const e of world.blasts) {
    if (seenBlasts.has(e.id)) continue;
    seenBlasts.set(e.id, ms);
    if (!primed) continue;
    const fx = {
      x: e.x,
      y: e.y,
      at: ms,
      color: color(e.owner),
      seed: e.id % 997,
      radius: e.radius,
    };
    blasts.push(fx);
    cues.push("boom");
    const near =
      !!local &&
      Math.hypot(local.view.x - e.x, local.view.feet - 26 - e.y) < 260;
    bursts.push({
      burst: { kind: "boom", x: e.x, y: e.y, at: ms },
      color: fx.color,
      local: near,
    });
    const top = ledgeTop(world, e.x, e.y);
    if (top) marks.push({ ...fx, y: top[1], width: 70 + (fx.seed % 20) });
  }
  for (const [id, at] of seenBlasts)
    if (ms - at > 2000 && !world.blasts.some((e) => e.id === id))
      seenBlasts.delete(id);
  while (blasts.length && ms - blasts[0]!.at > DEBRIS) blasts.shift();
  while (marks.length > 12 || (marks.length && ms - marks[0]!.at > SCORCH))
    marks.shift();
}
export function createBombs(scene: Phaser.Scene): Bombs {
  const layers = createLayers(scene);
  const { scorch, smoke, body, glow, tracked, seenBlasts, blasts, marks } =
    layers;
  let lastMs = 0;
  return {
    update(world, ms, reduced, keepers, color, local) {
      const cues: Cue[] = [],
        bursts: BombFrame["bursts"] = [];
      const dt = Math.max(0, Math.min(50, ms - lastMs));
      lastMs = ms;
      scorch.clear();
      smoke.clear();
      body.clear();
      glow.clear();
      const frame = { world, ms, reduced, color, cues, bursts, dt, local };
      paintWindup(layers, keepers, ms, reduced);
      paintPreview(layers, local);
      const live = new Set<number>();
      for (const b of world.bombs) {
        live.add(b.id);
        paintLive(layers, b, frame);
      }
      for (const id of tracked.keys()) if (!live.has(id)) tracked.delete(id);
      recordBlasts(layers, frame);
      paintMarks(layers, ms);
      paintBlasts(layers, ms, reduced);
      layers.primed = true;
      return { cues, bursts };
    },
    reset() {
      tracked.clear();
      seenBlasts.clear();
      blasts.length = 0;
      marks.length = 0;
      layers.primed = false;
    },
    destroy() {
      scorch.destroy();
      smoke.destroy();
      body.destroy();
      glow.destroy();
    },
  };
}
