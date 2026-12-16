import Phaser from "phaser";
import type { BallView } from "../engine/view.js";
import { COLORS, effectAge } from "./present.js";
export interface Spark {
  x: number;
  y: number;
  born: number;
  slot: number;
  core: boolean;
}

type Arena = NonNullable<BallView["arena"]>;
type Base = Arena["bases"][number];
type Pickup = Arena["pickups"][number];
type Ball = Arena["balls"][number];
type Trail = { x: number; y: number }[];
interface Frame {
  g: Phaser.GameObjects.Graphics;
  s: Arena;
  r: BallView["rules"];
  now: number;
  portraits: Phaser.GameObjects.Image[];
  labels: Phaser.GameObjects.Text[];
}
export function drawCourt({ s, r, g, now }: Frame) {
  const outline = r.vertices.map((p) => new Phaser.Math.Vector2(p.x, p.y));
  g.fillStyle(0x101e32);
  g.fillPoints(
    outline.map((p) => new Phaser.Math.Vector2(p.x, p.y + 6)),
    true,
  );
  g.fillStyle(0x0b1729);
  g.fillPoints(outline, true);
  if (s.tick >= r.frenzy - r.frenzyWarning) {
    const active = s.tick >= r.frenzy,
      pulse = 0.5 + Math.sin(now / (active ? 90 : 180)) * 0.5;
    g.fillStyle(
      active ? 0x5a164f : 0xffa43d,
      (active ? 0.055 : 0.025) + pulse * 0.025,
    );
    g.fillPoints(outline, true);
    g.lineStyle(
      active ? 7 : 4,
      active ? 0xff429a : 0xffa43d,
      0.12 + pulse * 0.18,
    );
    g.strokePoints(outline, true);
    if (active) {
      g.lineStyle(2, 0xff429a, 0.1 + pulse * 0.08);
      g.strokeCircle(500, 500, 175 + pulse * 8);
    }
  }
  g.lineStyle(12, 0x39cbef, 0.045);
  g.strokePoints(outline, true);
  g.lineStyle(2, 0x6db1c8, 0.35);
  g.strokePoints(outline, true);
  g.lineStyle(1, 0x578899, 0.08);
  g.strokeCircle(500, 500, 105);
  g.strokeCircle(500, 500, 110);
  for (const bumper of r.maps[s.mapId].bumpers) drawBumper(g, bumper, now);
}
function drawBumper(
  g: Phaser.GameObjects.Graphics,
  bumper: { x: number; y: number; radius: number },
  now: number,
) {
  const pulse = 0.5 + Math.sin(now / 160 + bumper.x) * 0.5;
  g.fillStyle(0x07111f, 0.95);
  g.fillCircle(bumper.x, bumper.y, bumper.radius + 5);
  g.fillStyle(0x6de7ff, 0.08 + pulse * 0.06);
  g.fillCircle(bumper.x, bumper.y, bumper.radius + 11 + pulse * 3);
  g.lineStyle(5, 0x6de7ff, 0.18);
  g.strokeCircle(bumper.x, bumper.y, bumper.radius + 4);
  g.lineStyle(2, 0xe8fbff, 0.9);
  g.strokeCircle(bumper.x, bumper.y, bumper.radius);
  g.fillStyle(0x42cbea, 0.8);
  g.fillCircle(bumper.x, bumper.y, 4);
}
function drawBlocks({ g }: Frame, b: Base, color: number) {
  for (const block of b.blocks) {
    if (!block.alive) continue;
    const x = b.x + block.x,
      y = b.y + block.y;
    g.fillStyle(0x010610, 0.8);
    g.fillRoundedRect(x - 6, y - 3, 12, 12, 2);
    g.fillStyle(color, 0.2);
    g.fillRoundedRect(x - 9, y - 9, 18, 18, 3);
    g.fillStyle(color, 0.9);
    g.fillRoundedRect(x - 6, y - 6, 12, 12, 2);
    g.fillStyle(0xffffff, 0.5);
    g.fillRect(x - 4, y - 5, 8, 2);
  }
}
function drawPaddle({ g, s, r }: Frame, b: Base, color: number) {
  const half =
    ((r.paddleHalf * r.paddle) / b.radius) * Math.pow(0.75, b.shrink.length);
  const stunned = b.stunUntil > s.tick;
  for (const [width, alpha] of [
    [22, 0.07],
    [15, 0.17],
    [r.paddleThick * 2, 1],
  ] as const) {
    g.lineStyle(
      width,
      b.stickyUntil > s.tick ? 0xffffff : color,
      alpha * (stunned ? 0.12 : 1),
    );
    g.beginPath();
    g.arc(b.x, b.y, b.radius, b.angle - half, b.angle + half);
    g.strokePath();
  }
  for (const angle of [b.angle - half, b.angle + half]) {
    g.fillStyle(color, stunned ? 0.15 : 1);
    g.fillCircle(
      b.x + Math.cos(angle) * b.radius,
      b.y + Math.sin(angle) * b.radius,
      r.paddleThick,
    );
  }
}
export function drawBase(frame: Frame, b: Base) {
  const { g, s, r, now, portraits } = frame;
  const color = COLORS[b.slot]!;
  if (!b.alive) {
    g.lineStyle(1, color, 0.12);
    g.strokeCircle(b.x, b.y, r.core + 5);
    return;
  }
  g.fillStyle(color, 0.035);
  g.fillCircle(b.x, b.y, r.paddleMin);
  // Faint limits show the available reach without cluttering the field.
  g.lineStyle(1, color, b.bot ? 0.045 : 0.12);
  g.strokeCircle(b.x, b.y, r.paddleMin);
  g.strokeCircle(b.x, b.y, r.paddleMax);
  g.lineStyle(1, color, 0.13);
  g.strokeCircle(b.x, b.y, b.radius);
  drawBlocks(frame, b, color);
  drawPaddle(frame, b, color);
  const exposed = !b.blocks.some((k) => k.alive);
  g.fillStyle(color, exposed ? 0.23 + Math.sin(now / 100) * 0.1 : 0.12);
  g.fillCircle(b.x, b.y, r.core + 10);
  g.lineStyle(2, color, 0.65);
  g.strokeCircle(b.x, b.y, r.core + 5);
  g.fillStyle(color);
  g.fillCircle(b.x, b.y, r.core);
  // A tiny visor gives the core a character without importing another game's avatar system.
  g.fillStyle(0x081525);
  g.fillRoundedRect(b.x - 12, b.y - 6, 24, 11, 4);
  g.fillStyle(0xffffff);
  g.fillRect(b.x - 7, b.y - 3, 4, 4);
  g.fillRect(b.x + 3, b.y - 3, 4, 4);
  portraits[b.slot]
    ?.setPosition(b.x, b.y)
    .setFrame(b.avatarId)
    .setVisible(true);
  if (b.thiefUntil > s.tick) {
    g.lineStyle(2, 0xffda66, 0.8);
    g.strokeCircle(b.x, b.y, r.core + 9);
  }
}
const powerColors = {
  shrink: 0xff429a,
  bomb: 0xffa43d,
  sticky: 0x35d9ff,
  thief: 0xb1ef3c,
  split: 0xbb79ff,
};
function drawIcon(g: Phaser.GameObjects.Graphics, p: Pickup, color: number) {
  // Distinct simple icons remain readable beneath a ball's glow.
  g.lineStyle(3, color);
  if (p.kind === "split") {
    g.strokeCircle(p.x - 6, p.y, 4);
    g.strokeCircle(p.x + 6, p.y, 4);
  } else if (p.kind === "bomb") {
    g.fillStyle(color);
    g.fillCircle(p.x, p.y + 2, 7);
    g.lineBetween(p.x + 3, p.y - 5, p.x + 8, p.y - 10);
  } else if (p.kind === "sticky") {
    g.beginPath();
    g.arc(p.x, p.y - 4, 8, 0, Math.PI);
    g.strokePath();
    g.lineBetween(p.x - 8, p.y - 4, p.x - 8, p.y - 10);
    g.lineBetween(p.x + 8, p.y - 4, p.x + 8, p.y - 10);
  } else if (p.kind === "thief") {
    g.strokeRect(p.x - 7, p.y - 7, 14, 14);
    g.lineBetween(p.x - 4, p.y, p.x + 4, p.y);
    g.lineBetween(p.x, p.y - 4, p.x, p.y + 4);
  } else {
    g.lineBetween(p.x - 10, p.y, p.x + 10, p.y);
    g.lineBetween(p.x - 10, p.y - 5, p.x - 10, p.y + 5);
    g.lineBetween(p.x + 10, p.y - 5, p.x + 10, p.y + 5);
  }
}
export function drawPickup({ now, g, r, labels }: Frame, p: Pickup, i: number) {
  const color = powerColors[p.kind],
    pulse = 1 + Math.sin(now / 180 + p.id) * 0.08;
  g.fillStyle(color, 0.07);
  g.fillCircle(p.x, p.y, 30 * pulse);
  g.fillStyle(0x081525, 0.95);
  g.fillCircle(p.x, p.y, r.pickupRadius);
  g.lineStyle(2, color);
  g.strokeCircle(p.x, p.y, r.pickupRadius * pulse);
  drawIcon(g, p, color);
  labels[i]!.setPosition(p.x, p.y + 30)
    .setText(p.kind.toUpperCase())
    .setColor(`#${color.toString(16).padStart(6, "0")}`)
    .setVisible(true);
}
function drawTrail(
  g: Phaser.GameObjects.Graphics,
  trail: Trail,
  color: number,
) {
  for (let i = 1; i < trail.length; i++) {
    g.lineStyle(1 + (i / trail.length) * 8, color, (i / trail.length) * 0.4);
    g.lineBetween(trail[i - 1]!.x, trail[i - 1]!.y, trail[i]!.x, trail[i]!.y);
  }
}
export function drawBall(
  { s, now, r, g }: Frame,
  b: Ball,
  trails: Map<number, Trail>,
) {
  const owner = s.bases.find((p) => p.id === b.owner),
    color = owner ? COLORS[owner.slot]! : 0xddefff;
  const trail = trails.get(b.id) ?? [];
  if (!b.held && s.phase === "playing") {
    trail.push({ x: b.x, y: b.y });
    if (trail.length > 16) trail.shift();
  } else trail.length = 0;
  trails.set(b.id, trail);
  drawTrail(g, trail, color);
  g.fillStyle(color, 0.09);
  g.fillCircle(b.x, b.y, 19);
  g.fillStyle(color, 0.25);
  g.fillCircle(b.x, b.y, 11);
  g.fillStyle(color);
  g.fillCircle(b.x, b.y, r.ballRadius);
  g.fillStyle(0xffffff);
  g.fillCircle(b.x - 1, b.y - 1, 3.5);
  if (b.bomb) {
    g.lineStyle(2, 0xffae32);
    g.strokeCircle(b.x, b.y, 10 + Math.sin(now / 60));
  }
}
export function drawSparks({ g, now }: Frame, sparks: Spark[]) {
  sparks = sparks.filter((p) => now - p.born < (p.core ? 700 : 320));
  for (const p of sparks) {
    const age = effectAge(now, p.born, p.core ? 700 : 320),
      color = COLORS[p.slot] ?? 0xddefff;
    g.lineStyle(2, color, 1 - age);
    g.strokeCircle(p.x, p.y, age * (p.core ? 75 : 22));
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4,
        distance = age * (p.core ? 90 : 30);
      g.fillStyle(color, 1 - age);
      g.fillRect(
        p.x + Math.cos(a) * distance - 2,
        p.y + Math.sin(a) * distance - 2,
        4,
        4,
      );
    }
  }
  return sparks;
}
