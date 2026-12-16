import type { WorldView } from "../engine/view.js";
import { ROCK_WARNING_STEPS, VIEW_W } from "../engine/view-kit.js";
import { noise } from "./backdrop.js";
import { hexA, seatColor } from "./palette.js";
import { roundRect, type Paint } from "./sprites.js";

export function drawShots(g: Paint, world: WorldView): void {
  g.save();
  g.globalCompositeOperation = "lighter";
  g.lineCap = "round";
  for (const b of world.bullets) {
    const x = b.x - world.camX,
      angle = Math.atan2(b.vy, b.vx - world.scroll),
      color = seatColor(b.slot);
    g.save();
    g.translate(x, b.y);
    g.rotate(angle);
    const tail = g.createLinearGradient(-28, 0, 0, 0);
    tail.addColorStop(0, hexA(color, 0));
    tail.addColorStop(1, hexA(color, 0.9));
    g.strokeStyle = tail;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-28, 0);
    g.lineTo(0, 0);
    g.stroke();
    g.fillStyle = "#ffffff";
    roundRect(g, -6, -2.2, 12, 4.4, 2);
    g.fill();
    g.fillStyle = "#ff4a3a";
    g.fillRect(4, -1.5, 3, 3);
    g.restore();
  }
  for (const b of world.bolts) {
    const x = b.x - world.camX,
      angle = Math.atan2(b.vy, b.vx - world.scroll);
    g.save();
    g.translate(x, b.y);
    g.rotate(angle);
    g.strokeStyle = "rgba(255,40,60,0.8)";
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(-14, 0);
    g.lineTo(6, 0);
    g.stroke();
    g.strokeStyle = "#ffe0e0";
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(-10, 0);
    g.lineTo(6, 0);
    g.stroke();
    g.restore();
  }
  g.restore();
}

function drawRock(g: Paint, world: WorldView, r: WorldView["rocks"][number]) {
  const x = r.x - world.camX;
  if (x < -40 || x > VIEW_W + 40) return;
  const rvx = r.vx - world.scroll;
  g.save();
  g.globalCompositeOperation = "lighter";
  for (let i = 1; i <= 5; i++) {
    g.fillStyle = `rgba(255,${110 - i * 12},40,${0.24 - i * 0.04})`;
    g.beginPath();
    g.arc(
      x - rvx * i * 3,
      r.y - r.vy * i * 3,
      r.r * (1 - i * 0.12),
      0,
      Math.PI * 2,
    );
    g.fill();
  }
  g.restore();
  g.save();
  g.translate(x, r.y);
  g.rotate(world.step * 0.08 + r.id);
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2,
      reach = r.r * (0.8 + noise(r.id, i) * 0.35);
    g.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach);
  }
  g.closePath();
  const molten = g.createRadialGradient(
    -r.r * 0.3,
    -r.r * 0.3,
    1,
    0,
    0,
    r.r * 1.1,
  );
  molten.addColorStop(0, "#ffd77a");
  molten.addColorStop(0.35, "#ff6a2a");
  molten.addColorStop(0.7, "#7a1c10");
  molten.addColorStop(1, "#2a0906");
  g.fillStyle = molten;
  g.shadowColor = "#ff5a2a";
  g.shadowBlur = 14;
  g.fill();
  g.shadowBlur = 0;
  g.strokeStyle = "#1a0503";
  g.lineWidth = 1.5;
  g.stroke();
  g.restore();
}
export function drawRocks(g: Paint, world: WorldView, time: number): void {
  const edge = world.crushX - world.camX;
  // Warnings: the crush zone glows and draws the line the rock will take.
  for (const w of world.warnings) {
    const left = Math.max(0, w.at - world.step),
      k = 1 - left / ROCK_WARNING_STEPS,
      pulse = 0.5 + 0.5 * Math.sin(time * 18);
    g.save();
    g.globalAlpha = 0.35 + 0.65 * pulse;
    g.strokeStyle = "#ff3b4e";
    g.setLineDash([8, 8]);
    g.lineDashOffset = -time * 60;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(edge + 34, w.y);
    g.lineTo(edge + 34 + 90 + k * 110, w.y);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = "#ff3b4e";
    g.beginPath();
    g.moveTo(edge + 22, w.y - 13);
    g.lineTo(edge + 36, w.y + 11);
    g.lineTo(edge + 8, w.y + 11);
    g.closePath();
    g.fill();
    g.fillStyle = "#1a0208";
    g.font = "bold 13px 'Press Start 2P', monospace";
    g.textAlign = "center";
    g.fillText("!", edge + 22, w.y + 9);
    g.restore();
  }
  for (const r of world.rocks) {
    drawRock(g, world, r);
  }
}
