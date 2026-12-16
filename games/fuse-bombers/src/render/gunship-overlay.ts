import { bubbleStrength } from "./gunship-pose.js";
import { lived, radiusOf, type Particles } from "./gunship-particles.js";
import type { Pose, GunshipState } from "./gunship-state.js";
import {
  INK,
  lighten,
  darken,
  mix,
  ellipse,
  fill,
  type Graphics,
} from "./gunship-paths.js";

const FRONT: ReadonlySet<string> = new Set(["spark", "shred", "fire"]);
/** Tint and opacity of the round puffs; -1 takes a light tint of the ship's colour. */
const PUFFS = {
  exhaust: [0xe4ecff, 0.45],
  smoke: [0xa7acb8, 0.62],
  soot: [0x34363f, 0.78],
  wisp: [-1, 0.3],
} as const;

/** Draws the particles in front of or behind the ship, in world pixels. */
export function drawParticles(
  g: Graphics,
  p: Particles,
  color: number,
  layer: "front" | "back",
) {
  for (const q of p.list) {
    if (FRONT.has(q.kind) !== (layer === "front")) continue;
    const [k, r] = [lived(q), radiusOf(q)];
    if (q.kind === "spark") {
      g.lineStyle(Math.max(1, r * 1.3), mix(0xfff6c0, 0xff8a2a, k), 1 - k / 2);
      g.lineBetween(q.x, q.y, q.x - q.vx * 0.035, q.y - q.vy * 0.035);
    } else if (q.kind === "shred") {
      // Two-sided fabric: the shade flips as it tumbles.
      const shade = Math.cos(2 * q.spin) > 0 ? color : darken(color, 0.35);
      g.fillStyle(shade, 1 - k * k * k);
      fill(g, ellipse(q.x, q.y, r, r * 0.55, q.spin));
    } else if (q.kind === "fire") {
      g.fillStyle(mix(0xfff1a8, 0xff4a1a, k), 0.9 * (1 - k));
      g.fillCircle(q.x, q.y, r);
      if (k < 0.35)
        g.fillStyle(0xffffff, 0.8 - 2.3 * k).fillCircle(q.x, q.y, r / 2);
    } else {
      const [tint, alpha] = PUFFS[q.kind];
      g.fillStyle(tint < 0 ? lighten(color, 0.5) : tint, alpha * (1 - k));
      g.fillCircle(q.x, q.y, r);
    }
  }
}

export function drawShock(g: Graphics, t: number, color: number) {
  if (t < 0.14) g.fillStyle(0xffffff, 0.9 - 6.4 * t).fillCircle(0, -4, 36);
  if (t < 0.45) {
    const k = t / 0.45;
    g.lineStyle(1 + 7 * (1 - k), lighten(color, 0.5), 1 - k);
    g.strokeCircle(0, -4, 30 * (0.5 + 1.7 * k));
  }
}
export function drawLoaded(
  g: Graphics,
  {
    color,
    pose,
    turret,
    state,
  }: {
    color: number;
    pose: Pose;
    turret: { y: number; barrel: number };
    state: GunshipState;
  },
) {
  const y = turret.y;
  const pulse = 0.5 + 0.5 * Math.sin(pose.time * 7);
  const [cos, sin] = [Math.cos(state.angle), Math.sin(state.angle)];
  const tip = {
    x: cos * (turret.barrel - 1),
    y: y - sin * (turret.barrel - 1),
  };
  g.fillStyle(color, 0.35 + 0.35 * pulse).fillCircle(0, y, 3.4 + pulse);
  g.fillStyle(lighten(color, 0.6)).fillCircle(0, y, 2);
  g.fillStyle(color, 0.3 + 0.3 * pulse).fillCircle(tip.x, tip.y, 5 + pulse);
  g.fillStyle(lighten(color, 0.7)).fillCircle(tip.x, tip.y, 2.2);
}
export function drawReload(g: Graphics, y: number, reload: number) {
  const done = Math.max(0, Math.min(1, reload));
  g.lineStyle(4.4, INK, 0.7).strokeCircle(0, y, 9.5);
  const start = -Math.PI / 2;
  if (done > 0) {
    g.lineStyle(2.4, 0xffffff, 0.95).beginPath();
    g.arc(0, y, 9.5, start, start + done * 2 * Math.PI).strokePath();
  }
}
export function drawShield(
  g: Graphics,
  {
    color,
    pose,
    bubbleRadius,
    shield: strength,
  }: { color: number; pose: Pose; bubbleRadius: number; shield: number },
) {
  // The flash outlives a shield the hit just broke, so the bubble is drawn for as long as either is up.
  const f = pose.shieldFlash;
  const shield = bubbleStrength(strength, f);
  if (shield <= 0) return;
  const [r, sweep] = [bubbleRadius, pose.time * 1.3];
  g.fillStyle(lighten(color, 0.75), 0.06 + 0.08 * shield + 0.25 * f).fillCircle(
    0,
    0,
    r,
  );
  g.lineStyle(6, lighten(color, 0.4), 0.2 + 0.2 * shield).strokeCircle(0, 0, r);
  g.lineStyle(2.2, 0xffffff, 0.4 + 0.5 * shield + 0.1 * f).strokeCircle(
    0,
    0,
    r,
  );
  g.lineStyle(3.5, 0xffffff, 0.6 * shield + 0.3 * f).beginPath();
  g.arc(0, 0, r - 5, Math.PI * 1.08, Math.PI * 1.36).strokePath();
  g.lineStyle(2, 0xffffff, 0.35 * shield).beginPath();
  g.arc(0, 0, r - 2.5, sweep, sweep + 0.7).strokePath();
}
