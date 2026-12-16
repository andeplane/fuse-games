import {
  CORE_RADIUS,
  DUEL_BASE_WIDTH,
  type BattleState,
} from "../game/simulation.js";
export const TEAM_COLORS = [
  "#68f0cd",
  "#ff8e73",
  "#91beff",
  "#dca9ff",
] as const;

export const TILE = 32;
const MAP_BACKGROUND = "#101b19";
const SITE_INK = "#edc16a";

export function canvasSurface(width: number, height: number, alpha = true) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { alpha });
  if (!context) throw new Error("Fuseparticles requires a 2D canvas");
  return { canvas, context };
}

export function strokeLine(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  endX: number,
  endY: number,
  color: string,
  width = 1,
): void {
  context.beginPath();
  context.moveTo(x, y);
  context.lineTo(endX, endY);
  context.strokeStyle = color;
  context.lineWidth = width;
  context.stroke();
}

function paintWall(
  context: CanvasRenderingContext2D,
  col: number,
  row: number,
): void {
  const x = col * TILE;
  const y = row * TILE;
  const tint = (col * 19 + row * 53) % 18;
  context.fillStyle = "#080e0ce8";
  context.fillRect(x + 3, y + 4, TILE, TILE);
  const face = context.createLinearGradient(x, y, x + TILE * 0.4, y + TILE);
  face.addColorStop(0, `rgb(${57 + tint}, ${69 + tint}, ${61 + tint})`);
  face.addColorStop(1, `rgb(${37 + tint}, ${48 + tint}, ${42 + tint})`);
  context.fillStyle = face;
  context.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
  strokeLine(context, x + 1, y + 1, x + TILE - 2, y + 1, "#889385a8", 1.7);
  strokeLine(context, x + 2, y + 2, x + 2, y + TILE - 2, "#75857570");
  for (let fleck = 0; fleck < 13; fleck += 1) {
    const u = (7 * fleck + 3 * col + 5 * row) % 27;
    const v = (17 * fleck + 13 * col + 7 * row) % 27;
    context.fillStyle = fleck % 3 ? "#e9f1dc0c" : "#0b151322";
    context.fillRect(x + 3 + u, y + 3 + v, 2, 1);
  }
}

function paintSite(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
): void {
  context.save();
  context.translate(x, y);
  context.rotate(Math.PI / 4);
  context.fillStyle = "#322c1d";
  context.fillRect(-10, -10, 20, 20);
  context.strokeStyle = SITE_INK;
  context.lineWidth = 2;
  context.strokeRect(-9, -9, 18, 18);
  context.fillStyle = "#ffd47b";
  context.fillRect(-2, -2, 4, 4);
  context.restore();
}

function paintBaseLane(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  side: number,
  color: string,
): void {
  const laneWidth = DUEL_BASE_WIDTH * TILE;
  const start = side === 0 ? 0 : width - laneWidth;
  const edge = side === 0 ? laneWidth : start;
  context.fillStyle = `${color}0a`;
  context.fillRect(start, 0, laneWidth, height);
  strokeLine(context, edge, 0, edge, height, `${color}66`, 2);
  for (let y = 0; y < height; y += TILE) {
    strokeLine(
      context,
      edge,
      y,
      edge + (side === 0 ? -7 : 7),
      y,
      `${color}99`,
      2,
    );
  }
}

function paintBaseZone(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
): void {
  context.beginPath();
  context.arc(x, y, CORE_RADIUS * TILE, 0, Math.PI * 2);
  context.fillStyle = `${color}0a`;
  context.fill();
  context.strokeStyle = `${color}66`;
  context.lineWidth = 2;
  context.stroke();
}

function paintTerrain(battle: BattleState, pixels: number): HTMLCanvasElement {
  const width = battle.cols * TILE;
  const height = battle.rows * TILE;
  const pixelHeight = Math.max(1, Math.round((pixels * height) / width));
  const { canvas, context } = canvasSurface(pixels, pixelHeight, false);
  context.setTransform(pixels / width, 0, 0, pixelHeight / height, 0, 0);
  const base = context.createLinearGradient(0, 0, width, height);
  base.addColorStop(0, "#142520");
  base.addColorStop(0.45, MAP_BACKGROUND);
  base.addColorStop(1, "#211e1a");
  context.fillStyle = base;
  context.fillRect(0, 0, width, height);
  for (let row = 0; row < battle.rows; row += 1) {
    for (let col = 0; col < battle.cols; col += 1) {
      const variation = ((col * 349 + row * 89 + col * row * 17) % 19) / 19;
      context.fillStyle = `rgba(181, 205, 172, ${0.024 * variation})`;
      context.fillRect(col * TILE + 1, row * TILE + 1, TILE - 2, TILE - 2);
      context.fillStyle = "#324038";
      context.fillRect(col * TILE, row * TILE, 1.6, 1.6);
    }
  }
  battle.cores.forEach((core, owner) => {
    const color = TEAM_COLORS[owner];
    if (!color) return;
    if (battle.cores.length === 2)
      paintBaseLane(context, width, height, owner, color);
    else paintBaseZone(context, core.x * TILE, core.y * TILE, color);
  });
  battle.walls.forEach((wall, index) => {
    if (wall)
      paintWall(context, index % battle.cols, Math.floor(index / battle.cols));
  });
  battle.sites.forEach(({ x, y }) => paintSite(context, x * TILE, y * TILE));
  return canvas;
}

export function createTerrainCache() {
  let terrain: HTMLCanvasElement | undefined;
  let terrainKey = "";
  return function terrainFor(battle: BattleState, terrainPixels: number) {
    const corePositions = battle.cores.map(({ x, y }) => `${x},${y}`);
    const sitePositions = battle.sites.map(({ x, y }) => `${x},${y}`);
    const key = `${battle.cols}/${battle.rows}:${terrainPixels}:${corePositions.join(";")}:${sitePositions.join(";")}:${battle.walls.map(Number).join("")}`;
    if (!terrain || terrainKey !== key) {
      terrain = paintTerrain(battle, terrainPixels);
      terrainKey = key;
    }
    return terrain;
  };
}
