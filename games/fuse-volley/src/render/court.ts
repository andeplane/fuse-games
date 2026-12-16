import {
  COURT_H,
  COURT_W,
  NET_CAP_RADIUS,
  NET_TOP_Y,
  POLE_HALF,
  SAND_Y,
} from "../engine/view-kit.js";
import {
  BALL,
  DUSK,
  INK,
  NET,
  NIGHT,
  SAND,
  SAND_DEEP,
  SIDE,
  WHITE,
  hexA,
} from "./palette.js";
import type { SceneArt } from "./scene.js";
const TAU = Math.PI * 2;

/** Where the backdrop is cut to widen it, in 800 px court units: left of here is the sun, right of it the palms. */
const ART_CUT = 640,
  BAND_MAX = 380;
/** An image's width in its own pixels. */
function artWidth(image: CanvasImageSource): number {
  const size = image as { naturalWidth?: number; width?: unknown };
  if (typeof size.naturalWidth === "number" && size.naturalWidth > 0)
    return size.naturalWidth;
  return typeof size.width === "number" && size.width > 0
    ? size.width
    : COURT_W;
}

export function drawCourt(
  W: number,
  art: () => SceneArt,
  c: CanvasRenderingContext2D,
  now: number,
  marginX = 0,
  marginY = 0,
  continuous = false,
): void {
  const court = continuous ? undefined : art().court;
  if (court) {
    drawArtCourt(W, c, court);
    return;
  }
  const sky = c.createLinearGradient(0, 0, 0, SAND_Y);
  sky.addColorStop(0, INK);
  sky.addColorStop(0.55, NIGHT);
  sky.addColorStop(1, DUSK);
  c.fillStyle = sky;
  c.fillRect(-marginX, -marginY, W + 2 * marginX, SAND_Y + marginY);
  if (continuous) {
    c.fillStyle = "#e2d9f7";
    for (let x = Math.floor(-marginX / 37) * 37; x < W + marginX; x += 37) {
      const phase = Math.abs(x * 13) % 107;
      for (let y = -marginY + phase; y < 285; y += 109) {
        c.globalAlpha = 0.22 + (phase % 13) / 50;
        c.fillRect(x + (phase % 15), y, 2, 2);
      }
    }
    c.globalAlpha = 1;
  }
  // A sun on the horizon and a calm sea.
  c.fillStyle = hexA(BALL, 0.85);
  c.beginPath();
  c.arc(190, 350, 46, Math.PI, 0);
  c.fill();
  c.fillStyle = hexA("#1a2a70", 0.9);
  c.fillRect(-marginX, 350, W + 2 * marginX, SAND_Y - 350);
  for (let i = 0; i < 6; i++) {
    c.fillStyle = hexA(SIDE[i % 2]!, 0.08 + 0.04 * Math.sin(now / 900 + i));
    c.fillRect(-marginX, 360 + i * 22, W + 2 * marginX, 2);
  }
  const sand = c.createLinearGradient(0, SAND_Y, 0, COURT_H);
  sand.addColorStop(0, SAND);
  sand.addColorStop(1, SAND_DEEP);
  c.fillStyle = sand;
  c.fillRect(-marginX, SAND_Y, W + 2 * marginX, COURT_H - SAND_Y + marginY);
  if (continuous) {
    c.fillStyle = hexA(SAND, 0.32);
    for (let y = SAND_Y + 18; y < COURT_H + marginY; y += 29) {
      for (let x = -marginX + ((y * 31) % 48); x < W + marginX; x += 48)
        c.fillRect(x, y, 8, 2);
    }
    c.strokeStyle = hexA(SIDE[0], 0.65);
    c.lineWidth = 3;
    c.strokeRect(0, SAND_Y, W, COURT_H - SAND_Y - 2);
  }
  c.fillStyle = hexA(SIDE[0], 0.8);
  c.fillRect(0, SAND_Y - 1, W, 2);
}

/**
 * The generated backdrop is 4:3 for the 800 px court. A wider court keeps the image at the same scale, palms and sun
 * where they were on the left and the right palms at the far edge, and widens the open sky, sea and sand between
 * them: bands cut from just left of the right palms, laid down flipped and unflipped in turn so every seam meets
 * itself.
 */
function drawArtCourt(
  W: number,
  c: CanvasRenderingContext2D,
  court: CanvasImageSource,
): void {
  if (W <= COURT_W) {
    c.drawImage(court, 0, 0, COURT_W, COURT_H);
    return;
  }
  const k = artWidth(court) / COURT_W;
  const extra = W - COURT_W;
  let bands = 2;
  while (extra / bands > BAND_MAX) bands += 2;
  const band = extra / bands;
  const piece = (from: number, width: number, x: number) =>
    c.drawImage(
      court,
      from * k,
      0,
      width * k,
      COURT_H * k,
      x,
      0,
      width + 0.6,
      COURT_H,
    );
  piece(0, ART_CUT, 0);
  for (let i = 0; i < bands; i++) {
    const x = ART_CUT + i * band;
    if (i % 2 === 0) {
      c.save();
      c.translate(x + band, 0);
      c.scale(-1, 1);
      piece(ART_CUT - band, band, -0.3);
      c.restore();
    } else piece(ART_CUT - band, band, x);
  }
  piece(ART_CUT, COURT_W - ART_CUT, ART_CUT + extra);
}

export function drawNet(
  netX: number,
  c: CanvasRenderingContext2D,
  now: number,
): void {
  const top = NET_TOP_Y,
    half = Math.max(3, POLE_HALF / 2);
  // The mesh: a neon grid hanging from the cap to two thirds of the way down.
  c.save();
  c.globalAlpha = 0.5;
  c.strokeStyle = NET;
  c.lineWidth = 1;
  const meshBottom = top + (SAND_Y - top) * 0.62;
  for (let y = top + 8; y <= meshBottom; y += 12) {
    c.beginPath();
    c.moveTo(netX - half - 6, y);
    c.lineTo(netX + half + 6, y);
    c.stroke();
  }
  c.restore();
  // The pole, glowing.
  const glow = c.createLinearGradient(netX - half * 3, 0, netX + half * 3, 0);
  glow.addColorStop(0, hexA(NET, 0));
  glow.addColorStop(0.5, hexA(NET, 0.35 + 0.05 * Math.sin(now / 500)));
  glow.addColorStop(1, hexA(NET, 0));
  c.fillStyle = glow;
  c.fillRect(netX - half * 3, top, half * 6, SAND_Y - top);
  const pole = c.createLinearGradient(netX - half, 0, netX + half, 0);
  pole.addColorStop(0, "#1d6c86");
  pole.addColorStop(0.5, WHITE);
  pole.addColorStop(1, "#1d6c86");
  c.fillStyle = pole;
  c.fillRect(netX - half, top, half * 2, SAND_Y - top);
  // The cap the ball rolls off.
  c.fillStyle = WHITE;
  c.shadowColor = NET;
  c.shadowBlur = 14;
  c.beginPath();
  c.arc(netX, top, Math.max(NET_CAP_RADIUS, half + 1), 0, TAU);
  c.fill();
  c.shadowBlur = 0;
}

export function drawShadow(
  c: CanvasRenderingContext2D,
  x: number,
  height: number,
  width: number,
): void {
  const lift = Math.max(0, height);
  const fade = Math.max(0.12, 1 - lift / 420);
  c.fillStyle = `rgba(4,2,20,${(0.42 * fade).toFixed(3)})`;
  c.beginPath();
  c.ellipse(
    x,
    SAND_Y + 6,
    width * (0.55 + 0.45 * fade),
    7 * fade + 2,
    0,
    0,
    TAU,
  );
  c.fill();
}
