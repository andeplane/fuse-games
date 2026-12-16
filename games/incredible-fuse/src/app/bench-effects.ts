import type { Machine } from "../game/machine.js";
import type { PartDrawing } from "./bench-art.js";
type Context = CanvasRenderingContext2D;

export function paintEffects(
  c: Context,
  machine: Machine,
  { kind, x, y, width: w, height: h, active }: PartDrawing,
  blowing: boolean,
  direction: number,
) {
  if ((kind === "lamp" || kind === "lens") && active) {
    c.save();
    c.translate(x, y);
    c.scale(direction, 1);
    paintBeam(c, w);
    c.restore();
  }
  if (blowing && machine.tick > 0) {
    c.save();
    c.translate(x, y);
    c.scale(direction, 1);
    paintAir(c, w, machine);
    c.restore();
  }
  if (active) {
    const radius = Math.max(w, h) * 0.72;
    const glow = c.createRadialGradient(x, y, 1, x, y, radius);
    glow.addColorStop(0, "#90f4cf42");
    glow.addColorStop(1, "#90f4cf00");
    c.fillStyle = glow;
    c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }
}

function paintBeam(c: Context, w: number) {
  const light = c.createLinearGradient(w * 0.4, 0, 180, 0);
  light.addColorStop(0, "#ffdf8770");
  light.addColorStop(1, "#f0dd6800");
  c.beginPath();
  c.moveTo(w * 0.4, -4);
  c.lineTo(180, -21);
  c.lineTo(180, 21);
  c.lineTo(w * 0.4, 4);
  c.closePath();
  c.fillStyle = light;
  c.fill();
}

function paintAir(c: Context, w: number, machine: Machine) {
  c.lineCap = "round";
  c.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const phase = (machine.tick * 2 + i * 17) % 58,
      dy = (i - 1.5) * 4;
    c.strokeStyle = "rgba(181,232,217," + (58 - phase) / 140 + ")";
    c.beginPath();
    c.moveTo(w * 0.5 + phase, dy);
    c.quadraticCurveTo(w * 0.5 + phase + 5, dy + 2, w * 0.5 + phase + 12, dy);
    c.stroke();
  }
}
