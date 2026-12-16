import type Phaser from "phaser";
import { boil } from "./art.js";
export interface Fx {
  x: number;
  y: number;
  at: number;
  color: number;
  seed: number;
  /** Blast radius, world units. */
  radius: number;
}

const FLASH = 140,
  WAVE = 420;
export const DEBRIS = 800,
  SCORCH = 7000;
interface Layers {
  glow: Phaser.GameObjects.Graphics;
  body: Phaser.GameObjects.Graphics;
  smoke: Phaser.GameObjects.Graphics;
  scorch: Phaser.GameObjects.Graphics;
  marks: (Fx & { width: number })[];
  blasts: Fx[];
}
export function paintMarks({ marks, scorch }: Layers, ms: number) {
  for (const m of marks) {
    const fade = 1 - (ms - m.at) / SCORCH;
    scorch
      .fillStyle(0x07080d, 0.55 * fade)
      .fillEllipse(m.x, m.y + 2, m.width, 9);
    scorch.lineStyle(1.5, 0x07080d, 0.5 * fade);
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI + (i + 0.5) * (Math.PI / 6) + boil(m.seed, i) * 0.2;
      scorch.lineBetween(
        m.x,
        m.y,
        m.x + Math.cos(a) * m.width * 0.6,
        m.y + Math.sin(a) * 18,
      );
    }
    scorch
      .fillStyle(0xff8a3d, 0.25 * Math.max(0, fade * 4 - 3))
      .fillEllipse(m.x, m.y + 1, m.width * 0.5, 4);
  }
}
export function paintBlasts(
  { blasts, body, glow, smoke }: Layers,
  ms: number,
  reduced: boolean,
) {
  for (const fx of blasts) {
    const age = ms - fx.at;
    if (age < FLASH) {
      const f = 1 - age / FLASH;
      glow
        .fillStyle(0xffffff, 0.9 * f)
        .fillCircle(fx.x, fx.y, fx.radius * (0.6 + 0.5 * (1 - f)));
      glow.fillStyle(0xffb347, 0.6 * f).fillCircle(fx.x, fx.y, fx.radius * 1.2);
    }
    if (age < WAVE) {
      const w = age / WAVE,
        r = 16 + (fx.radius + 26) * Math.sqrt(w);
      body
        .lineStyle(7 * (1 - w) + 1.5, 0xfff2d6, 1 - w)
        .strokeCircle(fx.x, fx.y, r);
      body
        .lineStyle(2.5 * (1 - w) + 0.5, fx.color, 1 - w)
        .strokeCircle(fx.x, fx.y, r * 0.82);
    }
    if (reduced) continue;
    const d = age / DEBRIS;
    for (let i = 0; i < 16; i++) {
      const a = (fx.seed * 2.4 + i * 2.39996) % (Math.PI * 2),
        speed = 140 + ((fx.seed + i * 37) % 9) * 30,
        t = age / 1000,
        x = fx.x + Math.cos(a) * speed * t,
        y = fx.y + Math.sin(a) * speed * t - 60 * t + 900 * t * t;
      if (i % 3)
        body
          .fillStyle(0x151823, 1 - d)
          .fillRect(x - 2, y - 2, 4 + (i % 2) * 2, 3 + (i % 3));
      else glow.fillStyle(0xffc56b, 1 - d).fillCircle(x, y, 2);
    }
    smoke
      .fillStyle(0x3d4254, 0.35 * (1 - d))
      .fillCircle(fx.x, fx.y - d * 40, 26 + d * 50);
  }
}
