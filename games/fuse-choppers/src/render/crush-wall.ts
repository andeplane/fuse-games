import { createSceneEffects } from "./scene-effects.js";
import type { WorldView } from "../engine/view.js";
import { VIEW_H } from "../engine/view-kit.js";
import { noise } from "./backdrop.js";
import { roundRect, type Paint } from "./sprites.js";

function drawWarning(g: Paint, edge: number) {
  const sx = edge - 150,
    sy = 212;
  g.shadowColor = "#ff2050";
  g.shadowBlur = 16;
  g.fillStyle = "rgba(38,2,14,0.88)";
  g.strokeStyle = "#ff4466";
  g.lineWidth = 2.5;
  roundRect(g, sx, sy, 112, 104, 8);
  g.fill();
  g.stroke();
  g.shadowBlur = 0;
  g.fillStyle = "#ff4466";
  g.beginPath();
  g.moveTo(sx + 56, sy + 10);
  g.lineTo(sx + 70, sy + 34);
  g.lineTo(sx + 42, sy + 34);
  g.closePath();
  g.fill();
  g.fillStyle = "#26020e";
  g.font = "bold 12px 'Press Start 2P', monospace";
  g.textAlign = "center";
  g.fillText("!", sx + 56, sy + 32);
  g.fillStyle = "#ffe0e6";
  g.font = "bold italic 17px 'Arial Black', Impact, sans-serif";
  g.fillText("CRUSH", sx + 56, sy + 56);
  g.fillText("ZONE", sx + 56, sy + 74);
  g.fillStyle = "#ff8aa0";
  g.font = "7px 'Press Start 2P', monospace";
  g.fillText("MOVING RIGHT!", sx + 56, sy + 92);
}
function boulders(g: Paint, edge: number, time: number) {
  const count = Math.min(60, Math.max(8, Math.ceil(edge / 26) * 6));
  for (let i = 0; i < count; i++) {
    const column = i % 6,
      x = edge - 18 - column * 32 - noise(i, 92) * 14,
      speed = 16 + (i % 3) * 9,
      y =
        ((((i * 71 + time * speed * (column % 2 ? -1 : 1)) % 640) + 640) %
          640) -
        50,
      size = 10 + noise(i, 93) * 17;
    if (x < -30) continue;
    g.beginPath();
    for (let k = 0; k < 6; k++) {
      const angle = (k / 6) * Math.PI * 2 + time * 0.4 * (i % 2 ? 1 : -1),
        reach = size * (0.75 + noise(i, k) * 0.4);
      g.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach);
    }
    g.closePath();
    g.fillStyle = "#1f030d";
    g.fill();
    g.strokeStyle = `rgba(255,${60 + (i % 4) * 30},90,${0.55 + 0.4 * Math.sin(time * 4 + i)})`;
    g.lineWidth = 1.6;
    g.stroke();
  }
}
function chevrons(g: Paint, edge: number, time: number) {
  // Chevrons pointing the way the wall moves.
  for (let row = 0; row < 3; row++) {
    const cy = 120 + row * 160,
      cx = edge - 58;
    if (cx < 10) break;
    for (let k = 0; k < 2; k++) {
      const phase = (time * 2.2 - k * 0.3 - row * 0.15) % 1,
        alpha = 0.35 + 0.65 * Math.max(0, Math.sin(phase * Math.PI));
      g.strokeStyle = `rgba(255,90,130,${alpha})`;
      g.lineWidth = 6;
      g.lineJoin = "miter";
      g.beginPath();
      g.moveTo(cx + k * 18 - 8, cy - 16);
      g.lineTo(cx + k * 18 + 6, cy);
      g.lineTo(cx + k * 18 - 8, cy + 16);
      g.stroke();
    }
  }
}
function wallBody(g: Paint, edge: number, jag: (y: number) => number) {
  // The glowing haze in front of the wall.
  const haze = g.createLinearGradient(edge, 0, edge + 110, 0);
  haze.addColorStop(0, "rgba(255,30,90,0.34)");
  haze.addColorStop(1, "rgba(255,30,90,0)");
  g.fillStyle = haze;
  g.fillRect(edge, 0, 110, VIEW_H);
  // The wall.
  g.beginPath();
  g.moveTo(-20, -20);
  for (let y = -20; y <= VIEW_H + 20; y += 18) g.lineTo(edge + jag(y), y);
  g.lineTo(-20, VIEW_H + 20);
  g.closePath();
  const body = g.createLinearGradient(edge - 320, 0, edge, 0);
  body.addColorStop(0, "#14020b");
  body.addColorStop(0.65, "#4a0620");
  body.addColorStop(1, "#8e0c38");
  g.fillStyle = body;
  g.fill();
}
function burningEdge(g: Paint, edge: number, jag: (y: number) => number) {
  // The burning edge.
  g.beginPath();
  for (let y = -20; y <= VIEW_H + 20; y += 18) g.lineTo(edge + jag(y), y);
  g.save();
  g.shadowColor = "#ff1450";
  g.shadowBlur = 22;
  g.strokeStyle = "#ff3b5c";
  g.lineWidth = 6;
  g.stroke();
  g.shadowBlur = 0;
  g.strokeStyle = "#ffd9b0";
  g.lineWidth = 2;
  g.stroke();
  g.restore();
}
export function crushWall(
  effects: ReturnType<typeof createSceneEffects>,
  random: () => number,
) {
  return function drawCrush(
    g: Paint,
    world: WorldView,
    time: number,
    emit: boolean,
  ): void {
    const edge = world.crushX - world.camX;
    if (edge < -60) return;
    const jag = (y: number) =>
      Math.sin(y * 0.045 + time * 3.1) * 7 +
      Math.sin(y * 0.13 - time * 5.3) * 4 +
      (noise(Math.floor(y / 18), 91) - 0.5) * 10;
    wallBody(g, edge, jag);
    // Tumbling molten boulders inside it.
    g.save();
    g.clip();

    boulders(g, edge, time);
    chevrons(g, edge, time);
    // The warning sign, once the wall is wide enough to carry it.
    if (edge > 170) {
      drawWarning(g, edge);
    }
    g.restore();
    burningEdge(g, edge, jag);
    if (emit)
      effects.add({
        x: world.crushX + jag(0) + random() * 6,
        y: random() * VIEW_H,
        vx: 40 + random() * 80 + world.scroll * 60,
        vy: -20 - random() * 40,
        color: random() < 0.5 ? "#ff7a3a" : "#ff3b8a",
        size: 1.2 + random() * 1.8,
        life: 0.5 + random() * 0.6,
      });
  };
}
/** A red pulse at the left of the screen when this device's chopper nears the crush zone. */
export function danger(
  g: Paint,
  world: WorldView,
  me: string,
  time: number,
): void {
  const mine = world.choppers.find((c) => c.id === me && c.state === "flying");
  if (!mine) return;
  const gap = mine.x - world.crushX;
  if (gap > 160) return;
  const k = (1 - Math.max(0, gap) / 160) * (0.6 + 0.4 * Math.sin(time * 10));
  const vignette = g.createLinearGradient(0, 0, 260, 0);
  vignette.addColorStop(0, `rgba(255,20,60,${0.45 * k})`);
  vignette.addColorStop(1, "rgba(255,20,60,0)");
  g.fillStyle = vignette;
  g.fillRect(0, 0, 260, VIEW_H);
}
