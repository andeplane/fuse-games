import { boil } from "./art.js";
import type { BombKeeper, Bombs } from "./bombs.js";
import { BOMB_VIEW, throwPreview, type WorldView } from "../engine/view.js";
import type Phaser from "phaser";

type Graphics = Phaser.GameObjects.Graphics;
interface Layers {
  body: Graphics;
  glow: Graphics;
}
type LocalPreview = Parameters<Bombs["update"]>[5];

export function paintBomb(
  { glow, body }: Layers,
  {
    x,
    y,
    radius,
    spin,
    squash,
    tint,
    lit,
    alpha,
  }: {
    x: number;
    y: number;
    radius: number;
    spin: number;
    squash: number;
    tint: number;
    lit: number;
    alpha: number;
  },
) {
  const sx = 1 + squash * 0.3,
    sy = 1 - squash * 0.3;
  body
    .fillStyle(0x07090f, 0.35 * alpha)
    .fillEllipse(x + 2, y + radius * sy + 1, radius * 1.8, 4);
  body
    .fillStyle(0x0b0e18, alpha)
    .fillEllipse(x, y, (radius + 2) * 2 * sx, (radius + 2) * 2 * sy);
  // A halo in the owner's colour keeps the dark iron readable on dark stone.
  glow
    .fillStyle(lit > 0 ? 0xff3b30 : tint, (lit > 0 ? 0.5 : 0.3) * alpha)
    .fillCircle(x, y, radius * 2.1);
  body
    .fillStyle(lit > 0 ? 0xff3b30 : 0x3a4058, alpha)
    .fillEllipse(x, y, radius * 2 * sx, radius * 2 * sy);
  body
    .lineStyle(1.5, 0xe6e8f5, 0.8 * alpha)
    .strokeEllipse(x, y, radius * 2 * sx, radius * 2 * sy);
  // Owner band and highlight turn with the spin.
  const cx = Math.cos(spin),
    cy = Math.sin(spin);
  body
    .lineStyle(3, tint, alpha)
    .lineBetween(
      x - cx * radius * 0.9 * sx,
      y - cy * radius * 0.9 * sy,
      x + cx * radius * 0.9 * sx,
      y + cy * radius * 0.9 * sy,
    );
  body
    .fillStyle(0xfff1d1, 0.55 * alpha)
    .fillCircle(x - radius * 0.35, y - radius * 0.4 * sy, radius * 0.28);
  // Fuse cap on the rim, perpendicular to the band.
  const fx = x - cy * (radius + 2) * sx,
    fy = y + cx * (radius + 2) * sy;
  body
    .lineStyle(3, 0xc9a86a, alpha)
    .lineBetween(x - cy * radius * sx, y + cx * radius * sy, fx, fy);
  return { fx, fy };
}
export function paintWindup(
  layers: Layers,
  keepers: readonly BombKeeper[],
  ms: number,
  reduced: boolean,
) {
  const { glow, body } = layers;
  // Wind-up: the bomb held high, a glow that grows, a ring that fills.
  for (const k of keepers) {
    if (k.charge <= 0 || k.alpha < 0.5) continue;
    const hx = k.x + k.facing * 14,
      hy = k.feet - 70,
      full = k.charge >= 1,
      pulse = reduced ? 1 : 0.85 + Math.sin(ms / 70) * 0.15;
    glow
      .fillStyle(full ? 0xfff2c4 : k.color, 0.28 * pulse)
      .fillCircle(hx, hy, 12 + 18 * k.charge);
    paintBomb(layers, {
      x: hx,
      y: hy,
      radius: BOMB_VIEW.radius * 0.85,
      spin: -0.6 * k.facing,
      squash: 0,
      tint: k.color,
      lit: 0,
      alpha: k.alpha,
    });
    glow
      .fillStyle(0xffd27a, 0.9)
      .fillCircle(
        hx - 6 * k.facing,
        hy - 9,
        2.5 + (reduced ? 0 : boil(Math.floor(ms / 45), k.x | 0)),
      );
    body
      .lineStyle(3, 0x0b0e18, 0.7 * k.alpha)
      .strokeCircle(k.x, k.feet - 31, 34);
    body.lineStyle(full ? 4 : 3, full ? 0xfff2c4 : k.color, k.alpha);
    body.beginPath();
    body.arc(
      k.x,
      k.feet - 31,
      34,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * Math.min(1, k.charge),
    );
    body.strokePath();
  }
}
export function paintPreview({ body }: Layers, local: LocalPreview) {
  // The local thrower's arc: dots where a release now would send the bomb.
  if (local?.aim) {
    const points = throwPreview(local.view, local.aim);
    points.forEach((p, i) => {
      const last = i === points.length - 1,
        fade = 1 - i / (points.length + 4);
      body
        .fillStyle(0x0b0e18, 0.55 * fade)
        .fillCircle(p.x, p.y, last ? 5 : 3.8);
      body
        .fillStyle(last ? 0xff8f6b : 0xfff1d1, 0.9 * fade)
        .fillCircle(p.x, p.y, last ? 3.5 : 2.4);
    });
    const end = points.at(-1);
    if (end)
      body
        .lineStyle(1.5, 0xff8f6b, 0.45)
        .strokeCircle(end.x, end.y, BOMB_VIEW.blast);
  }
}
