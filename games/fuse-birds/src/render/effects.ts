import type Phaser from "phaser";
import { UNIT, type WorldView, type Fact } from "../engine/view.js";
import type { ArenaFrame } from "./arena.js";
import { projectShot } from "../engine/view-kit.js";
type Graphics = Phaser.GameObjects.Graphics;

export function paintWater(
  g: Graphics,
  view: WorldView,
  waterTime: number,
  { left, right, bottom }: { left: number; right: number; bottom: number },
) {
  g.clear();
  g.fillStyle(0x071e39, 0.93).fillRect(
    left,
    view.water,
    right - left,
    bottom - view.water,
  );
  const glowDepth = Math.min(120, view.height - view.water);
  for (let depth = 0; depth < glowDepth; depth += 4)
    g.fillStyle(0x096ce3, 0.34 * (1 - depth / glowDepth) ** 2).fillRect(
      left,
      view.water + depth,
      right - left,
      Math.min(4, glowDepth - depth),
    );
  g.lineStyle(1.2, 0x48e4f5, 0.8).beginPath();
  const waveStart = Math.floor(left / 4) * 4;
  for (let x = waveStart; x <= Math.ceil(right / 4) * 4; x += 4) {
    const y = view.water + Math.sin(x / 32 + waterTime / 1000) * 0.7;
    if (x === waveStart) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.strokePath();
  for (let i = 0; i < 25; i++) {
    const x = (i * 71 + waterTime / 100) % view.width;
    g.lineStyle(0.7, 0x44a8e5, 0.32).lineBetween(
      x,
      view.water + 8 + (i % 4) * 11,
      x + 25,
      view.water + 8 + (i % 4) * 11,
    );
  }
}

export function paintShots(g: Graphics, frame: ArenaFrame, view: WorldView) {
  for (const p of view.projectiles) {
    const x = p.x / UNIT,
      y = p.y / UNIT;
    g.fillStyle(p.kind === "pebble" ? 0xd4f5f4 : 0xffb472, 0.12).fillCircle(
      x,
      y,
      6,
    );
    g.fillStyle(p.kind === "pebble" ? 0xecffef : 0xffca80).fillCircle(
      x,
      y,
      p.kind === "scatter" ? 2.6 : 1.6,
    );
  }
  if (frame.aim && view.phase === "aiming") {
    const bird = view.players[view.active]!,
      x = bird.x / UNIT,
      y = bird.y / UNIT;
    const direction = frame.aim.vx >= 0 ? 1 : -1,
      sx = x + direction * 11;
    g.lineStyle(2, 0xbc855d)
      .lineBetween(sx, y + 6, sx, y - 8)
      .lineBetween(sx, y - 4, sx - 4, y - 11)
      .lineBetween(sx, y - 4, sx + 4, y - 11);
    const pullX = sx - frame.aim.vx / 170,
      pullY = y - 10 - frame.aim.vy / 170;
    g.lineStyle(0.8, 0xffafd0)
      .lineBetween(sx - 4, y - 11, pullX, pullY)
      .lineBetween(sx + 4, y - 11, pullX, pullY);
    g.fillStyle(0xe7eeee).fillCircle(pullX, pullY, 2);
    const points = projectShot(view, frame.aim);
    points.forEach((p, i) =>
      g
        .fillStyle(0xc5fff4, 0.8 * (1 - i / (points.length + 1)))
        .fillCircle(p.x, p.y, 1.2),
    );
  }
}

export function paintBlast(
  g: Graphics,
  fact: Fact,
  age: number,
  reducedMotion: boolean,
) {
  const x = fact.x!,
    y = fact.y!,
    fade = 1 - age;
  const radius = fact.radius ?? 10,
    size = reducedMotion ? radius : radius * (0.2 + age * 1.3);
  g.fillStyle(0xffbe76, fade * 0.16).fillCircle(x, y, size);
  g.lineStyle(1.5, 0xffe3a7, fade).strokeCircle(x, y, size);
  if (!reducedMotion)
    for (let i = 0; i < 9; i++) {
      const angle = (i * Math.PI * 2) / 9,
        reach = radius * age * 1.9;
      g.fillStyle(i % 2 ? 0x75fff1 : 0xffb475, fade).fillCircle(
        x + Math.cos(angle) * reach,
        y + Math.sin(angle) * reach + age * age * 14,
        1.8 * fade,
      );
    }
}
