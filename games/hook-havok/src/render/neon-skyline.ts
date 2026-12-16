import type Phaser from "phaser";
import { NEON, random } from "./neon-palette.js";
const css = (color: number, alpha: number) =>
  `rgba(${color >> 16},${(color >> 8) & 255},${color & 255},${alpha})`;

function paintFarSkyline(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  width: number,
  height: number,
) {
  // Far skyline with sparse lit windows.
  const base = height * 0.86;
  for (let x = -20; x < width;) {
    const w = 40 + rand() * 90,
      h = height * (0.12 + rand() * 0.24);
    ctx.fillStyle = "#130d2d";
    ctx.fillRect(x, base - h, w, h + height);
    for (let wy = base - h + 10; wy < base - 6; wy += 14)
      for (let wx = x + 6; wx < x + w - 6; wx += 11)
        if (rand() < 0.07) {
          ctx.fillStyle = css(rand() < 0.5 ? NEON.amber : NEON.cyan, 0.45);
          ctx.fillRect(wx, wy, 4, 5);
        }
    x += w + rand() * 12;
  }
}
function paintNearSkyline(
  ctx: CanvasRenderingContext2D,
  rand: () => number,
  width: number,
  height: number,
) {
  // Near skyline: taller, darker, with neon strips and antenna lights.
  for (let x = -40; x < width;) {
    const w = 70 + rand() * 150,
      h = height * (0.18 + rand() * 0.3);
    ctx.fillStyle = "#08081a";
    ctx.fillRect(x, height - h, w, h);
    if (rand() < 0.5) {
      ctx.fillStyle = css(rand() < 0.5 ? NEON.magenta : NEON.cyan, 0.55);
      ctx.fillRect(x + w * (0.2 + rand() * 0.6), height - h + 20, 3, h * 0.5);
    }
    if (rand() < 0.4) {
      ctx.strokeStyle = "#1a1a33";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + w / 2, height - h);
      ctx.lineTo(x + w / 2, height - h - 40);
      ctx.stroke();
      ctx.fillStyle = css(NEON.red, 0.8);
      ctx.fillRect(x + w / 2 - 2, height - h - 44, 4, 4);
    }
    x += w + rand() * 30;
  }
}
/** The skyline, stars, haze and the tower's scaffold, painted once into a canvas. */
export function paintBackdrop(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  scale: number,
): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Cannot paint the neon skyline.");
  ctx.scale(scale, scale);
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#04051a");
  sky.addColorStop(0.45, "#100a33");
  sky.addColorStop(0.74, "#3a0d50");
  sky.addColorStop(0.88, "#190a31");
  sky.addColorStop(1, "#05050e");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  const rand = random(1260);
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.15 + rand() * 0.5})`;
    const s = rand() < 0.1 ? 2 : 1;
    ctx.fillRect(rand() * width, rand() * height * 0.62, s, s);
  }
  for (const [x, y, r, color] of [
    [width * 0.28, height * 0.78, width * 0.42, NEON.magenta],
    [width * 0.76, height * 0.8, width * 0.36, NEON.cyan],
  ] as const) {
    const haze = ctx.createRadialGradient(x, y, 0, x, y, r);
    haze.addColorStop(0, css(color, 0.22));
    haze.addColorStop(1, css(color, 0));
    ctx.fillStyle = haze;
    ctx.fillRect(0, 0, width, height);
  }
  paintFarSkyline(ctx, rand, width, height);
  paintNearSkyline(ctx, rand, width, height);
  // The tower's steel scaffold behind the play: girders and cross bracing.
  const girders = [70, 530, 770, width - 770, width - 530, width - 70];
  ctx.strokeStyle = "#1a2240";
  ctx.lineWidth = 3;
  for (let i = 0; i + 1 < girders.length; i += 2)
    for (let y = 140; y + 160 <= height; y += 160) {
      ctx.beginPath();
      ctx.moveTo(girders[i]!, y);
      ctx.lineTo(girders[i + 1]!, y + 160);
      ctx.moveTo(girders[i + 1]!, y);
      ctx.lineTo(girders[i]!, y + 160);
      ctx.stroke();
    }
  for (const x of girders) {
    ctx.fillStyle = "#121a31";
    ctx.fillRect(x - 7, 100, 14, height);
    ctx.fillStyle = css(NEON.cyan, 0.16);
    ctx.fillRect(x - 7, 100, 1.5, height);
  }
  const vignette = ctx.createRadialGradient(
    width / 2,
    height * 0.45,
    height * 0.35,
    width / 2,
    height / 2,
    width * 0.62,
  );
  vignette.addColorStop(0, "rgba(2,2,8,0)");
  vignette.addColorStop(1, "rgba(2,2,8,0.55)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
  scene.textures.addCanvas(key, canvas);
}
