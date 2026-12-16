import type { BattleState } from "../game/simulation.js";
import {
  canvasSurface,
  strokeLine,
  TEAM_COLORS,
  TILE,
} from "./battle-terrain.js";
import type { Turn } from "./map-turn.js";
import type { FieldLayout } from "./battle-layout.js";
export function paintMote(color: string): HTMLCanvasElement {
  const { canvas, context } = canvasSurface(40, 40);
  const glow = context.createRadialGradient(20, 20, 0, 20, 20, 20);
  glow.addColorStop(0, "#f3fff0");
  glow.addColorStop(0.17, color);
  glow.addColorStop(0.29, `${color}99`);
  glow.addColorStop(0.54, `${color}27`);
  glow.addColorStop(1, `${color}00`);
  context.fillStyle = glow;
  context.fillRect(0, 0, 40, 40);
  return canvas;
}

function paintTeamMark(context: CanvasRenderingContext2D, owner: number): void {
  context.beginPath();
  switch (owner) {
    case 0:
      context.arc(0, 0, 4.5, 0, Math.PI * 2);
      break;
    case 1:
      context.rect(-4, -4, 8, 8);
      break;
    case 2:
      context.moveTo(0, -5);
      context.lineTo(5, 4);
      context.lineTo(-5, 4);
      break;
    case 3:
      context.moveTo(0, -5.5);
      context.lineTo(5.5, 0);
      context.lineTo(0, 5.5);
      context.lineTo(-5.5, 0);
      break;
  }
  context.closePath();
  context.fill();
}

function paintCore(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  owner: number,
  color: string,
  alive: boolean,
): void {
  context.save();
  context.translate(x, y);
  context.rotate(angle);
  context.globalAlpha = alive ? 1 : 0.3;
  context.fillStyle = "#0d1917";
  context.strokeStyle = color;
  context.lineWidth = 2.5;
  context.beginPath();
  context.moveTo(-14, -12);
  context.lineTo(5, -12);
  context.lineTo(17, 0);
  context.lineTo(5, 12);
  context.lineTo(-14, 12);
  context.closePath();
  context.fill();
  context.stroke();
  context.rotate(-angle);
  context.fillStyle = color;
  paintTeamMark(context, owner);
  context.restore();
}

function paintTowers(
  context: CanvasRenderingContext2D,
  battle: BattleState,
): void {
  for (const tower of battle.towers) {
    const site = battle.sites[tower.site];
    const color = TEAM_COLORS[tower.owner];
    if (!site || !color) continue;
    const x = site.x * TILE;
    const y = site.y * TILE;
    context.fillStyle = "#0d1917";
    context.fillRect(x - 10, y - 10, 20, 20);
    context.strokeStyle = color;
    context.lineWidth = 2.5;
    context.strokeRect(x - 9, y - 9, 18, 18);
    if (tower.kind === "laser") {
      strokeLine(context, x - 4, y + 4, x + 4, y - 4, color, 2);
    } else {
      context.fillStyle = color;
      context.fillRect(x - 4, y - 1, 8, 2);
    }
  }
}

function paintParticles(
  context: CanvasRenderingContext2D,
  particles: BattleState["particles"],
  motes: readonly HTMLCanvasElement[],
  counts: number[],
): void {
  for (const particle of particles) {
    const { x, y, vx, vy, owner, radius } = particle;
    const color = TEAM_COLORS[owner];
    const mote = motes[owner];
    if (!color || !mote) continue;
    counts[owner] = (counts[owner] ?? 0) + 1;
    const px = x * TILE;
    const py = y * TILE;
    const speed = Math.hypot(vx, vy);
    if (speed > 0) {
      const tailScale = Math.min(TILE * 0.013, 14 / speed);
      strokeLine(
        context,
        px - vx * tailScale,
        py - vy * tailScale,
        px,
        py,
        `${color}a8`,
        Math.max(1, radius * TILE * 0.65),
      );
    }
    const size = Math.max(15, Math.min(35, radius * TILE * 5));
    context.drawImage(mote, px - size / 2, py - size / 2, size, size);
  }
}

function paintBorderGrid(
  context: CanvasRenderingContext2D,
  { pixels, pixelHeight, scale, offsetX, offsetY, dpr }: FieldLayout,
) {
  context.setTransform(1, 0, 0, 1, 0, 0);
  // The field's unclaimed terrain continues under the controls, while
  // its marked boundary keeps off-map taps distinct from build sites.
  context.fillStyle = "#192520";
  context.fillRect(0, 0, pixels, pixelHeight);
  const step = Math.max(6, Math.round(TILE * scale));
  const startX = Math.round(offsetX * dpr) % step;
  const startY = Math.round(offsetY * dpr) % step;
  context.fillStyle = "#23322a";
  for (let x = startX; x < pixels; x += step)
    context.fillRect(x, 0, 1, pixelHeight);
  for (let y = startY; y < pixelHeight; y += step)
    context.fillRect(0, y, pixels, 1);
}

export function paintField(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
  layout: FieldLayout,
  turn: Turn,
  terrain: HTMLCanvasElement,
) {
  const {
    pixels,
    pixelHeight,
    scale,
    expanded,
    offsetX,
    offsetY,
    dpr,
    fieldWidth,
    fieldHeight,
    width,
    height,
  } = layout;
  if (canvas.width !== pixels || canvas.height !== pixelHeight) {
    canvas.width = pixels;
    canvas.height = pixelHeight;
  }
  if (expanded) paintBorderGrid(context, layout);
  const dx = offsetX * dpr;
  const dy = offsetY * dpr;
  if (turn === "left")
    context.setTransform(0, -scale, scale, 0, dx, dy + fieldHeight * dpr);
  else if (turn === "right")
    context.setTransform(0, scale, -scale, 0, dx + fieldWidth * dpr, dy);
  else context.setTransform(scale, 0, 0, scale, dx, dy);
  context.drawImage(terrain, 0, 0, width, height);
  if (expanded) {
    context.lineWidth = 1 / scale;
    context.strokeStyle = "#72927d";
    context.strokeRect(0, 0, width, height);
  }
}

export function paintTeams(
  context: CanvasRenderingContext2D,
  battle: BattleState,
  motes: HTMLCanvasElement[],
  teamCount: number,
) {
  const width = battle.cols * TILE,
    height = battle.rows * TILE;
  const counts = Array<number>(teamCount).fill(0);
  if (teamCount) {
    battle.ownership.forEach((owner, index) => {
      const color = TEAM_COLORS[owner];
      if (!color || battle.walls[index]) return;
      context.fillStyle = `${color}21`;
      context.fillRect(
        (index % battle.cols) * TILE,
        Math.floor(index / battle.cols) * TILE,
        TILE,
        TILE,
      );
    });
    paintParticles(context, battle.particles, motes, counts);
    paintTowers(context, battle);
  }
  battle.cores.forEach((core, owner) => {
    const color = TEAM_COLORS[owner];
    if (!color) return;
    const x = core.x * TILE;
    const y = core.y * TILE;
    const angle = Math.atan2(height / 2 - y, width / 2 - x);
    paintCore(context, x, y, angle, owner, color, core.hp > 0);
  });
  return counts;
}
