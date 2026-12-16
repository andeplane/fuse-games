import type { Body, Machine, Part, PartKind, Puzzle } from "../game/machine.js";
import { socketPosition, type LinkKind } from "../game/machine-links.js";
import type { PartDrawing } from "./bench-art.js";

export interface BoardPoint {
  x: number;
  y: number;
}
export interface BoardOverlay {
  selected?: number;
  link?: LinkKind;
  cursor?: BoardPoint;
  ghost?: { kind: PartKind; flip: boolean };
}
type Context = CanvasRenderingContext2D;

export interface BoardFrame {
  c: Context;
  machine: Machine;
  parts: Map<number, Part>;
  bodies: Map<number, Body>;
  overlay: BoardOverlay;
}

export function corners(
  c: Context,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
) {
  const l = Math.min(7, w / 3, h / 3);
  c.strokeStyle = color;
  c.lineWidth = 1.5;
  c.beginPath();
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const px = x + (a * w) / 2,
        py = y + (b * h) / 2;
      c.moveTo(px - a * l, py);
      c.lineTo(px, py);
      c.lineTo(px, py - b * l);
    }
  c.stroke();
}

export function drawLink(
  c: Context,
  p: BoardPoint,
  q: BoardPoint,
  kind: LinkKind,
) {
  const dx = q.x - p.x,
    dy = q.y - p.y,
    len = Math.hypot(dx, dy) || 1;
  c.save();
  c.lineCap = "round";
  c.lineJoin = "round";
  c.beginPath();
  if (kind === "belt") {
    const ox = (-dy / len) * 3,
      oy = (dx / len) * 3;
    c.moveTo(p.x + ox, p.y + oy);
    c.lineTo(q.x + ox, q.y + oy);
    c.lineTo(q.x - ox, q.y - oy);
    c.lineTo(p.x - ox, p.y - oy);
    c.closePath();
  } else {
    c.moveTo(p.x, p.y);
    c.quadraticCurveTo(
      (p.x + q.x) / 2,
      (p.y + q.y) / 2 + Math.min(25, len * 0.12),
      q.x,
      q.y,
    );
  }
  c.strokeStyle = "#0b1b22";
  c.lineWidth = 4;
  c.stroke();
  c.strokeStyle =
    kind === "rope" ? "#d6ae7d" : kind === "belt" ? "#a6b5b0" : "#72dccc";
  c.lineWidth = 2;
  c.stroke();
  if (kind !== "wire") {
    c.strokeStyle = kind === "belt" ? "#42616b" : "#96714c";
    c.lineWidth = 1.1;
    c.setLineDash([2, 5]);
    // Links follow their endpoints. The moving parts carry the simulation's rotation and direction.
    c.stroke();
  }
  c.restore();
}

export function paintLinks({ c, machine, parts, bodies }: BoardFrame) {
  for (const [index, link] of machine.links.entries()) {
    if (machine.broken.includes(index)) continue;
    const a = parts.get(link.a),
      b = parts.get(link.b);
    if (!a || !b) continue;
    const aCenter = a.kind === "popper" ? a : (bodies.get(a.id) ?? a),
      bCenter = b.kind === "popper" ? b : (bodies.get(b.id) ?? b);
    const p = socketPosition(a, link.kind, aCenter, bCenter),
      q = socketPosition(b, link.kind, bCenter, aCenter);
    drawLink(c, p, q, link.kind);
  }
}

export function paintQuota(
  { c, machine }: BoardFrame,
  objective: Puzzle["objective"],
) {
  if (objective?.kind === "quota") {
    const { x, y, width, height } = objective.region;
    const count = machine.bodies.filter(
      (body) =>
        objective.candidates.includes(body.id) &&
        body.x >= x &&
        body.x <= x + width &&
        body.y >= y &&
        body.y <= y + height,
    ).length;
    c.save();
    c.fillStyle = "#78d6bc13";
    c.fillRect(x, y, width, height);
    c.strokeStyle = "#8ae4c5";
    c.lineWidth = 1.2;
    c.setLineDash([4, 4]);
    c.strokeRect(x + 0.5, y + 0.5, width - 1, height - 1);
    c.setLineDash([]);
    corners(c, x + width / 2, y + height / 2, width, height, "#a7ebc7");
    c.fillStyle = "#244b46";
    c.fillRect(x + 3, y + height - 13, 37, 10);
    c.font = "bold 8px monospace";
    c.textAlign = "left";
    c.fillStyle = "#bff0d5";
    c.fillText(count + " / " + objective.count, x + 7, y + height - 5);
    c.restore();
  }
}

export function paintTarget(
  c: Context,
  machine: Machine,
  part: Part,
  { targets, objective }: Pick<Puzzle, "targets" | "objective">,
  { x, y, width: w, height: h }: PartDrawing,
) {
  if (machine.mode === "build" && targets.includes(part.id)) {
    corners(c, x, y, w + 8, h + 8, "#79d5c58c");
    if (targets.length === 1) {
      c.font = "600 8px monospace";
      c.fillStyle = "#a3e8db";
      c.textAlign = "center";
      c.fillText("TARGET", x, y + h / 2 + 14);
    }
  }
  if (
    machine.mode === "build" &&
    objective?.kind === "select" &&
    objective.forbidden.includes(part.id)
  ) {
    corners(c, x, y, w + 8, h + 8, "#ef947e");
    c.font = "600 8px monospace";
    c.fillStyle = "#ffbba8";
    c.textAlign = "center";
    c.fillText("KEEP OFF", x, y + h / 2 + 14);
  }
}
