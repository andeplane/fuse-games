import type { WorldView } from "../engine/view.js";
import {
  CEMETERY_WIDTH,
  CEMETERY_HEIGHT,
  skyline,
  paths,
  lawn,
  gravestones,
  obstacles,
} from "./cemetery.js";
export { CEMETERY_WIDTH, CEMETERY_HEIGHT };
export function cemeteryFrame(width: number, height: number) {
  const scale = Math.min(width / CEMETERY_WIDTH, height / CEMETERY_HEIGHT);
  const x = (width - CEMETERY_WIDTH * scale) / 2;
  const y = (height - CEMETERY_HEIGHT * scale) / 2;
  return { scale, x, y, marginX: x / scale, marginY: y / scale };
}

export const COLORS = ["#64e4ef", "#ff927c", "#edc75b", "#b39aff", "#a2e482"];
export type Paint = Pick<
  CanvasRenderingContext2D,
  | "clearRect"
  | "createLinearGradient"
  | "fillStyle"
  | "fillRect"
  | "beginPath"
  | "ellipse"
  | "fill"
  | "font"
  | "textAlign"
  | "fillText"
  | "shadowColor"
  | "shadowBlur"
  | "moveTo"
  | "lineTo"
  | "roundRect"
  | "save"
  | "translate"
  | "rotate"
  | "restore"
  | "strokeStyle"
  | "lineWidth"
  | "stroke"
  | "quadraticCurveTo"
  | "bezierCurveTo"
  | "closePath"
  | "arc"
  | "globalAlpha"
>;

function brush(c: Paint) {
  const ellipse = (
    x: number,
    y: number,
    rx: number,
    ry: number,
    color: string,
  ) => {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
  };
  const rect = (x: number, y: number, a: number, b: number, color: string) => {
    c.fillStyle = color;
    c.fillRect(x, y, a, b);
  };
  const text = (
    s: string,
    x: number,
    y: number,
    size = 12,
    color = "#c2dcd5",
  ) => {
    c.font = `bold ${size}px monospace`;
    c.fillStyle = color;
    c.textAlign = "center";
    c.fillText(s, x, y);
  };
  return { c, ellipse, rect, text };
}
export type Brush = ReturnType<typeof brush>;
type Ghost = WorldView["ghosts"][number];
type Hunter = WorldView["hunters"][number];

function emerging({ c, text }: Brush, w: WorldView) {
  for (const g of w.ghosts) {
    if (g.carrier) continue;
    if (g.emerge) {
      c.strokeStyle = "#88ffc68c";
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(g.x, g.y + 8, 30 - g.emerge / 2, 12, 0, 0, Math.PI * 2);
      c.stroke();
      text("✦", g.x, g.y - 12, 18, "#8af5c8");
    }
  }
}

function ribbons(c: Paint, w: WorldView) {
  for (const h of w.hunters) {
    const g = w.ghosts.find((g) => g.id === h.beam && !g.carrier);
    if (!g) continue;
    c.strokeStyle = COLORS[h.slot] + "55";
    c.lineWidth = 18;
    c.beginPath();
    c.moveTo(h.x + h.dx * 17, h.y + h.dy * 17 - 9);
    c.lineTo(g.x, g.y - 8);
    c.stroke();
    c.strokeStyle = COLORS[h.slot]!;
    c.lineWidth = 2;
    for (let k = 0; k < 3; k++) {
      c.beginPath();
      c.moveTo(h.x, h.y - 9);
      c.quadraticCurveTo(
        (g.x + h.x) / 2 + Math.sin(w.tick * 0.6 + k) * 12,
        (g.y + h.y) / 2 - 18 + k * 9,
        g.x,
        g.y - 8,
      );
      c.stroke();
    }
  }
}

function ghost({ c, ellipse, text }: Brush, w: WorldView, g: Ghost) {
  const size = g.kind === 4 ? 24 : 15;
  const color = g.kind === 4 ? "#ffbb9a" : "#9df3cf";
  const bob = Math.sin(w.tick * 0.16 + g.id) * 3;
  ellipse(g.x, g.y + 16, size, 6, "#0c182a88");
  c.save();
  c.translate(g.x, g.y + bob);
  c.shadowColor = color;
  c.shadowBlur = 18;
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(-size, size);
  c.bezierCurveTo(
    -size * 1.5,
    -size * 1.4,
    size * 1.5,
    -size * 1.4,
    size,
    size,
  );
  c.lineTo(size * 0.4, size * 0.7);
  c.lineTo(0, size * 1.1);
  c.lineTo(-size * 0.4, size * 0.7);
  c.closePath();
  c.fill();
  c.shadowBlur = 0;
  ellipse(-size * 0.3, -2, 3, 5, "#153644");
  ellipse(size * 0.3, -2, 3, 5, "#153644");
  ellipse(0, 8, 4, 5, "#153644");
  c.strokeStyle = g.tug ? "#fff3bb" : color;
  c.lineWidth = 3;
  c.beginPath();
  c.arc(
    0,
    0,
    size + 7,
    -Math.PI / 2,
    -Math.PI / 2 + (Math.PI * 2 * g.resistance) / (g.kind === 4 ? 100 : 36),
  );
  c.stroke();
  c.restore();
  text(g.tug ? "TUG!" : `+${g.kind}`, g.x, g.y - size - 15, 11, color);
}

function hunterSuit({ c, ellipse, rect }: Brush, h: Hunter, color: string) {
  // Oversized containment tank, flexible hose and compact hunter.
  rect(-23, -25, 24, 37, "#111e2d");
  rect(-20, -23, 19, 30, "#4a7081");
  rect(-17, -20, 13, 24, "#8ae7d033");
  for (let i = 0; i < h.tank.length; i++) {
    ellipse(-11, -15 + i * 4, 5, 4, "#adffdd");
    rect(-13, -17 + i * 4, 1, 2, "#1a4352");
    rect(-10, -17 + i * 4, 1, 2, "#1a4352");
  }
  rect(-21, -26, 21, 4, "#b8b08b");
  rect(-21, 6, 21, 4, "#b8b08b");
  rect(-9, -6, 25, 23, color);
  rect(-8, 14, 9, 9, "#142335");
  rect(8, 14, 9, 9, "#142335");
  ellipse(6, -14, 12, 13, "#d3af8c");
  ellipse(6, -22, 15, 7, color);
  rect(-9, -21, 30, 4, "#152c3d");
  rect(3, -19, 15, 8, "#223b48");
  rect(7, -18, 8, 3, "#9cece5");
  c.strokeStyle = "#182534";
  c.lineWidth = 7;
  c.beginPath();
  c.moveTo(-20, 5);
  c.bezierCurveTo(-36, 28, 28, 33, 22, -1);
  c.stroke();
  c.strokeStyle = "#778c8a";
  c.lineWidth = 2;
  c.stroke();
  const angle = Math.atan2(h.dy, h.dx);
  c.save();
  c.rotate(angle);
  rect(8, -6, 25, 9, "#9daaad");
  rect(29, -9, 9, 15, "#253d4c");
  c.restore();
}

function hunter(paint: Brush, w: WorldView, h: Hunter, me: string) {
  const { c, ellipse, text } = paint;
  const color = COLORS[h.slot]!;
  ellipse(h.x, h.y + 15, 24, 9, "#09152199");
  if (h.id === me) {
    c.strokeStyle = color;
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(h.x, h.y + 15, 29, 12, 0, 0, Math.PI * 2);
    c.stroke();
  }
  c.save();
  c.translate(h.x, h.y);
  if (h.protection && w.tick % 4 < 2) c.globalAlpha = 0.65;
  hunterSuit(paint, h, color);
  c.restore();
  text(h.id === me ? "YOU" : `P${h.slot + 1}`, h.x, h.y - 43, 11, color);
  text(`${h.tank.length}/5`, h.x, h.y + 36, 10, "#d1eae1");
  if (h.deposit) {
    c.strokeStyle = "#f1d691";
    c.lineWidth = 5;
    c.beginPath();
    c.arc(
      h.x,
      h.y,
      34,
      -Math.PI / 2,
      -Math.PI / 2 + (Math.PI * 2 * h.deposit) / 25,
    );
    c.stroke();
  }
  if (h.pulse) {
    c.strokeStyle = color + "aa";
    c.lineWidth = 3;
    c.beginPath();
    const a = Math.atan2(h.dy, h.dx);
    c.arc(h.x, h.y, 105 - h.pulse * 8, a - 0.8, a + 0.8);
    c.stroke();
  }
}

/** Cosmetic drawing only. Every position, resistance and tank is supplied by the simulation. */
export function draw(
  ctx: Paint,
  w: WorldView,
  me: string,
  { marginX = 0, marginY = 0 } = {},
): void {
  const c = ctx;
  const { graves: GRAVES, shrines: SHRINES, walls: WALLS } = w.arena;
  const left = -marginX;
  const top = -marginY;
  const width = CEMETERY_WIDTH + 2 * marginX;
  const height = CEMETERY_HEIGHT + 2 * marginY;
  c.clearRect(left, top, width, height);
  const sky = c.createLinearGradient(0, 0, 0, 620);
  sky.addColorStop(0, "#111729");
  sky.addColorStop(0.5, "#213a40");
  sky.addColorStop(1, "#121f2b");
  c.fillStyle = sky;
  c.fillRect(left, top, width, height);
  const paint = brush(c);
  skyline(paint);
  if (marginX > 0 || marginY > 0) paths(paint, { left, top, width, height });
  lawn(paint);
  gravestones(paint, GRAVES);
  obstacles(paint, WALLS, SHRINES);
  emerging(paint, w);
  ribbons(c, w);
  for (const g of w.ghosts) {
    if (!g.carrier && !g.emerge) ghost(paint, w, g);
  }
  for (const h of [...w.hunters].sort((a, b) => a.y - b.y))
    hunter(paint, w, h, me);
  // Low mist stays beneath labels and never masks targets.
  for (let i = 0; i < 4; i++)
    paint.ellipse(
      160 + i * 250 + Math.sin(w.tick * 0.008 + i) * 24,
      570 - i * 135,
      170,
      12,
      "#b2eee007",
    );
}
