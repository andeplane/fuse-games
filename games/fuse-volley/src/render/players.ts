import {
  type BallView,
  type BlobView,
  type WorldView,
} from "../engine/view.js";
import {
  BODY_RADIUS,
  BODY_UP,
  HEAD_RADIUS,
  HEAD_UP,
  SAND_Y,
} from "../engine/view-kit.js";
import {
  INK,
  PIXEL_FONT,
  PUPIL,
  SIDE,
  SIDE_DEEP,
  SIDE_LIGHT,
  WHITE,
  hexA,
} from "./palette.js";
import type { JellyPose } from "./jelly.js";
import type { SceneArt } from "./scene.js";
import { type Hue, moodOf, type Mood } from "./scene-teams.js";
const TAU = Math.PI * 2;

/** The sprite's art: its alpha box is 326 × 433 of a 384 × 448 image, feet on the bottom edge. */
const SPRITE_W = 384,
  SPRITE_H = 448,
  SPRITE_BODY_H = 433;

/** The head's top above the feet in an unsquashed blob, px. */
const BLOB_H = HEAD_UP[0] + HEAD_RADIUS;

const TEAR = "#8fe9ff";

interface PlayerArt {
  art: () => SceneArt;
  flashes: readonly [number, number];
  hues: readonly [Hue, Hue];
}

function drawBody(
  c: CanvasRenderingContext2D,
  blob: BlobView,
  pose: JellyPose,
  hue: Hue,
  h: number,
): void {
  const body = c.createRadialGradient(-10, -h * 0.55, 4, 0, -h * 0.4, h * 0.7);
  body.addColorStop(0, SIDE_LIGHT[hue]);
  body.addColorStop(0.45, SIDE[hue]);
  body.addColorStop(1, SIDE_DEEP[hue]);
  c.fillStyle = body;
  const bodyY = -(BODY_UP[blob.frame]! * pose.stretch),
    headY = -(HEAD_UP[blob.frame]! * pose.stretch);
  c.beginPath();
  c.ellipse(
    0,
    bodyY,
    BODY_RADIUS,
    BODY_UP[blob.frame]! * pose.stretch,
    0,
    0,
    TAU,
  );
  c.fill();
  c.beginPath();
  c.arc(0, headY, HEAD_RADIUS, 0, TAU);
  c.fill();
  c.shadowBlur = 0;
  c.fillStyle = hexA(WHITE, 0.55);
  c.beginPath();
  c.ellipse(-9, headY - 10, 7, 4, -0.5, 0, TAU);
  c.fill();
}

interface Gaze {
  toward: number;
  eyeY: number;
  happy: boolean;
  sad: boolean;
  blink: number;
  lookX: number;
  lookY: number;
  distance: number;
}

function drawEye(
  c: CanvasRenderingContext2D,
  dx: number,
  { toward, eyeY, happy, sad, blink, lookX, lookY, distance }: Gaze,
): void {
  const ex = dx + toward * 3;
  if (happy) {
    // Eyes squeezed shut in a smile: two arches.
    c.strokeStyle = PUPIL;
    c.lineWidth = 3;
    c.beginPath();
    c.arc(ex, eyeY + 3, 6, Math.PI * 1.12, Math.PI * 1.88);
    c.stroke();
    return;
  }
  const open = (1 - blink * 0.92) * (sad ? 0.8 : 1);
  c.fillStyle = WHITE;
  c.beginPath();
  c.ellipse(ex, eyeY, 6.6, 8.6 * open, 0, 0, TAU);
  c.fill();
  if (open > 0.3) {
    c.fillStyle = PUPIL;
    c.beginPath();
    c.arc(
      ex + (lookX / distance) * 2.8,
      eyeY + (lookY / distance) * 3.6 * open,
      3.4,
      0,
      TAU,
    );
    c.fill();
    c.fillStyle = WHITE;
    c.beginPath();
    c.arc(
      ex + (lookX / distance) * 2.8 - 1.2,
      eyeY + (lookY / distance) * 3.6 * open - 1.4,
      1.1,
      0,
      TAU,
    );
    c.fill();
  }
  if (sad) {
    // A brow sloping down and outwards over each eye.
    const out = Math.sign(dx);
    c.strokeStyle = PUPIL;
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(ex - out * 6, eyeY - 13);
    c.lineTo(ex + out * 7, eyeY - 8);
    c.stroke();
  }
}

function drawFace(
  c: CanvasRenderingContext2D,
  blob: BlobView,
  pose: JellyPose,
  ball: BallView,
  mood: Mood,
  nowMs: number,
): void {
  const side = blob.side;
  // Eyes on the head, looking at the ball; after a rally the side that lost it looks down, sad, and the side that
  // won it beams. Drawing only: the mood is read off the view, the same on every device.
  const eyeY = -(HEAD_UP[blob.frame]! * pose.stretch) - 4;
  const toward = side === 0 ? 1 : -1;
  const sad = mood === "sad",
    happy = mood === "happy";
  const lookX = sad ? 0 : ball.x - blob.x,
    lookY = sad ? 1 : ball.y - (blob.y + eyeY),
    distance = Math.hypot(lookX, lookY) || 1;
  c.lineCap = "round";
  const eyes = {
    toward,
    eyeY,
    happy,
    sad,
    blink: pose.blink,
    lookX,
    lookY,
    distance,
  };
  for (const dx of [-9, 9]) drawEye(c, dx, eyes);
  if (sad || happy) {
    const mx = toward * 3,
      my = eyeY + 16;
    c.strokeStyle = PUPIL;
    c.lineWidth = 2.6;
    c.beginPath();
    if (sad) c.arc(mx, my + 5, 7, Math.PI * 1.2, Math.PI * 1.8);
    else c.arc(mx, my - 5, 8, Math.PI * 0.15, Math.PI * 0.85);
    c.stroke();
  }
  if (sad) {
    // A tear under the outer eye, welling up and running down once a second.
    const t = (nowMs % 1000) / 1000;
    const tx = -toward * 6 - toward * 5,
      ty = eyeY + 8 + 14 * t;
    c.fillStyle = hexA(TEAR, 0.9 * (1 - t * t));
    c.beginPath();
    c.moveTo(tx, ty - 5);
    c.quadraticCurveTo(tx + 3.4, ty, tx, ty + 2.6);
    c.quadraticCurveTo(tx - 3.4, ty, tx, ty - 5);
    c.fill();
  }
}

function drawBlob(
  { art, flashes, hues }: PlayerArt,
  c: CanvasRenderingContext2D,
  blob: BlobView,
  pose: JellyPose,
  ball: BallView,
  local: boolean,
  mood: Mood = "calm",
  nowMs = 0,
): void {
  const side = blob.side,
    hue = hues[side];
  const height = HEAD_UP[blob.frame]! + HEAD_RADIUS;
  const squash = BLOB_H / height;
  const h = height * pose.stretch,
    w = BLOB_H * (SPRITE_W / SPRITE_BODY_H) * Math.sqrt(squash / pose.stretch);
  const image = art().blobs?.[hue];
  c.save();
  c.translate(blob.x, blob.y);
  c.transform(1, 0, -pose.lean, 1, 0, 0);
  // A glow in the team's colour; brighter for a moment after a touch.
  c.shadowColor = SIDE[hue];
  c.shadowBlur = 12 + 18 * flashes[side];
  if (image) {
    const drawnH = h * (SPRITE_H / SPRITE_BODY_H);
    c.drawImage(image, -w / 2, -drawnH, w, drawnH);
  } else {
    drawBody(c, blob, pose, hue, h);
  }
  c.shadowBlur = 0;
  if (flashes[side] > 0.02) {
    c.globalCompositeOperation = "lighter";
    c.fillStyle = hexA(SIDE_LIGHT[hue], 0.25 * flashes[side]);
    c.beginPath();
    c.arc(0, -(HEAD_UP[blob.frame]! * pose.stretch), HEAD_RADIUS + 4, 0, TAU);
    c.fill();
    c.globalCompositeOperation = "source-over";
  }
  drawFace(c, blob, pose, ball, mood, nowMs);
  c.restore();
  if (local) {
    // A small marker over this device's own blob.
    const y = blob.y - h - 22;
    c.fillStyle = SIDE[hue];
    c.beginPath();
    c.moveTo(blob.x - 7, y);
    c.lineTo(blob.x + 7, y);
    c.lineTo(blob.x, y + 9);
    c.closePath();
    c.fill();
  }
}

/** Two or three a side, a name on the sand under each blob, so teammates of one colour can tell themselves apart. */
function drawTag(
  hues: readonly [Hue, Hue],
  c: CanvasRenderingContext2D,
  blob: BlobView,
  tag: string,
  row = 0,
): void {
  if (!tag) return;
  const text = Array.from(tag.toUpperCase()).slice(0, 10).join("");
  c.font = `8px ${PIXEL_FONT}`;
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = hexA(INK, 0.6);
  c.fillText(text, blob.x + 1, SAND_Y + 31 + 13 * row);
  c.fillStyle = hexA(SIDE_LIGHT[hues[blob.side]], 0.9);
  c.fillText(text, blob.x, SAND_Y + 30 + 13 * row);
}

/**
 * Three teams of two, the waiting team: its two blobs small on a bench at the top between the scores, in its colour,
 * with its name and points, so everyone sees who comes on next.
 */
function drawBench(
  players: PlayerArt,
  c: CanvasRenderingContext2D,
  view: WorldView,
  poses: readonly JellyPose[],
  label: string,
  outcome: WorldView | null,
): void {
  const W = view.court.width;
  if (view.format !== "2v2v2") return;
  const team = (3 - view.onCourt[0] - view.onCourt[1]) as Hue,
    color = SIDE[team],
    y = 128,
    scale = 0.5;
  c.save();
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  c.fillStyle = hexA(INK, 0.45);
  c.fillRect(W / 2 - 96, 20, 192, 128);
  c.strokeStyle = hexA(color, 0.7);
  c.lineWidth = 2;
  c.strokeRect(W / 2 - 96, 20, 192, 128);
  c.font = `9px ${PIXEL_FONT}`;
  c.fillStyle = hexA(WHITE, 0.75);
  c.fillText("NEXT UP", W / 2, 38);
  c.font = `22px ${PIXEL_FONT}`;
  c.shadowColor = color;
  c.shadowBlur = 12;
  c.fillStyle = WHITE;
  c.fillText(String(outcome?.points[team] ?? "–"), W / 2, 66);
  c.shadowBlur = 0;
  c.font = `8px ${PIXEL_FONT}`;
  c.fillStyle = SIDE_LIGHT[team];
  c.fillText(Array.from(label.toUpperCase()).slice(0, 20).join(""), W / 2, 82);
  // The bench itself, and the two blobs waiting on it.
  c.fillStyle = hexA(color, 0.6);
  c.fillRect(W / 2 - 70, y + 1, 140, 3);
  let index = 0;
  for (const [slot, blob] of view.blobs.entries()) {
    if (!blob.benched) continue;
    const x = W / 2 + (index++ === 0 ? -34 : 34);
    c.save();
    c.translate(x, y);
    c.scale(scale, scale);
    const sat = { ...blob, x: 0, y: 0, side: 0 as const };
    drawBlob(
      { ...players, hues: [team, team] },
      c,
      sat,
      poses[slot]!,
      { ...view.ball, x: view.ball.x - x, y: view.ball.y - y },
      false,
    );

    c.restore();
  }
  c.restore();
}

function drawTags(
  g: CanvasRenderingContext2D,
  view: WorldView,
  hues: readonly [Hue, Hue],
  tags: readonly string[],
): void {
  const onCourt = view.blobs.filter((blob) => !blob.benched);
  for (const blob of onCourt) {
    // Blobs stacked on each other: the names go under one another, the lowest blob's first.
    const row = onCourt.filter(
      (other) =>
        other !== blob &&
        Math.abs(other.x - blob.x) < 64 &&
        (other.y > blob.y ||
          (other.y === blob.y &&
            view.blobs.indexOf(other) < view.blobs.indexOf(blob))),
    ).length;
    drawTag(hues, g, blob, tags[view.blobs.indexOf(blob)] ?? "", row);
  }
}

interface Lineup {
  poses: readonly JellyPose[];
  local: number;
  nowMs: number;
  labels: readonly string[];
  outcome: WorldView | null;
  tags: readonly string[] | undefined;
}

export function drawPlayers(
  g: CanvasRenderingContext2D,
  view: WorldView,
  players: PlayerArt,
  { poses, local, nowMs, labels, outcome, tags }: Lineup,
): void {
  if (tags && view.court.team > 1) drawTags(g, view, players.hues, tags);
  for (const [slot, blob] of view.blobs.entries())
    if (!blob.benched)
      drawBlob(
        players,
        g,
        blob,
        poses[slot]!,
        view.ball,
        slot === local,
        outcome?.pointCounter === view.pointCounter &&
          (view.phase === "dead" || view.phase === "over")
          ? moodOf(outcome, blob.side)
          : "calm",
        nowMs,
      );
  drawBench(players, g, view, poses, labels[2] ?? "", outcome);
}
