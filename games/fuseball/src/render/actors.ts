import type { BubbleView, RiderView, WorldView } from "../engine/view.js";
import {
  BALL_RADIUS,
  BUBBLE_RADIUS,
  RIDER_RADIUS,
  type MapDef,
} from "../engine/view-kit.js";
import {
  BALL,
  BALL_HOT,
  PIXEL_FONT,
  TEAM,
  TEAM_DEEP,
  TEAM_LIGHT,
  teamColor,
  WHITE,
  hexA,
} from "./palette.js";
import { drawRider, frameFor, type Paint } from "./sprites.js";
import { copies } from "./wrap.js";
import type { Effects } from "./effects.js";
type Point = { x: number; y: number };
const TAU = Math.PI * 2;
const TAIL = 7,
  TAIL_RESET_DISTANCE = 60,
  BUBBLE_SWELL_MS = 160;
function tether(g: Paint, at: Point, r: RiderView, held?: BubbleView) {
  // A hard bubble is held on a thread of light.
  if (held?.active && held.hard) {
    const dx = held.x - r.x,
      dy = held.y - r.y;
    if (Math.abs(dx) + Math.abs(dy) < 160) {
      g.fillStyle = hexA(TEAM_LIGHT[r.slot], 0.7);
      for (let i = 1; i < 8; i++)
        g.fillRect(at.x + (dx * i) / 8 - 0.5, at.y + (dy * i) / 8 - 0.5, 1, 1);
    }
  }
}
function fuse(
  g: Paint,
  at: Point,
  r: RiderView,
  frame: ReturnType<typeof frameFor>,
  now: number,
) {
  // The fuse: it trails from the helmet against the rider's motion and burns at the tip.
  const low = frame === "slide" ? 8 : 0,
    fx0 = at.x - r.facing * (frame === "slide" ? 6 : 3),
    fy0 = at.y - RIDER_RADIUS + low,
    sx = Math.max(-2.4, Math.min(2.4, -r.vx * 1.3 - r.facing * 0.9)),
    sy = Math.max(-2.4, Math.min(2.4, -r.vy * 1.3 - 0.9));
  g.fillStyle = TEAM_DEEP[r.slot];
  for (let i = 1; i <= 4; i++)
    g.fillRect(fx0 + sx * i - 1, fy0 + sy * i - 1 + i * i * 0.12, 2, 2);
  const tipX = fx0 + sx * 5,
    tipY = fy0 + sy * 5 + 3,
    flick = Math.floor(now / 55 + r.slot) % 3;
  g.fillStyle = hexA(BALL, 0.4);
  g.fillRect(tipX - 2.5, tipY - 0.5, 5, 1);
  g.fillRect(tipX - 0.5, tipY - 2.5, 1, 5);
  g.fillStyle = flick === 0 ? WHITE : BALL;
  g.fillRect(tipX - 1.5, tipY - 1.5, 3, 3);
  if (flick === 1) g.fillRect(tipX + 2, tipY - 3, 1, 1);
  if (flick === 2) g.fillRect(tipX - 3, tipY + 1, 1, 1);

  if (r.sliding) {
    // Speed lines behind a slide.
    g.fillStyle = hexA(TEAM_LIGHT[r.slot], 0.6);
    for (let i = 0; i < 3; i++)
      g.fillRect(
        at.x - r.facing * (12 + i * 5 + ((now / 30 + i * 3) % 5)) - 3,
        at.y + 2 + i * 3,
        6,
        1,
      );
  }
}
function marker(
  g: Paint,
  at: Point,
  r: RiderView,
  view: WorldView,
  now: number,
) {
  // This device's rider wears a marker, and says so while the countdown runs.
  const top = at.y - RIDER_RADIUS - 9 - Math.sin(now / 180) * 1.5;
  g.fillStyle = WHITE;
  g.fillRect(at.x - 3, top, 6, 1);
  g.fillRect(at.x - 2, top + 1, 4, 1);
  g.fillRect(at.x - 1, top + 2, 2, 1);
  if (view.phase === "countdown") {
    g.font = `6px ${PIXEL_FONT}`;
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.fillStyle = TEAM_LIGHT[r.slot];
    g.fillText("YOU", at.x, top - 3);
  }
}
function ring(g: Paint, at: Point, r: number, color: string) {
  // The second ring: nothing pops this one.
  g.beginPath();
  g.arc(at.x, at.y, r + 4.5, 0, TAU);
  g.lineWidth = 5;
  g.strokeStyle = hexA(color, 0.25);
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = color;
  g.stroke();
}
function paintBall(g: Paint, at: Point, tint: string, turn: number) {
  const glow = g.createRadialGradient(
    at.x,
    at.y,
    BALL_RADIUS - 2,
    at.x,
    at.y,
    BALL_RADIUS + 9,
  );
  glow.addColorStop(0, hexA(tint, 0.45));
  glow.addColorStop(1, hexA(tint, 0));
  g.fillStyle = glow;
  g.beginPath();
  g.arc(at.x, at.y, BALL_RADIUS + 9, 0, TAU);
  g.fill();
  g.beginPath();
  g.arc(at.x, at.y, BALL_RADIUS, 0, TAU);
  g.fillStyle = BALL;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = tint === BALL ? "#b8860b" : tint;
  g.stroke();
  // A dark band across it turns as it travels.
  g.strokeStyle = "#7a5200";
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(
    at.x + Math.cos(turn) * (BALL_RADIUS - 2),
    at.y + Math.sin(turn) * (BALL_RADIUS - 2),
  );
  g.lineTo(
    at.x - Math.cos(turn) * (BALL_RADIUS - 2),
    at.y - Math.sin(turn) * (BALL_RADIUS - 2),
  );
  g.stroke();
  g.beginPath();
  g.arc(at.x - 2.5, at.y - 2.5, 2.6, 0, TAU);
  g.fillStyle = BALL_HOT;
  g.fill();
}

type Layer = { g: Paint; fx: Effects };
function bubble({ g, fx }: Layer, map: MapDef, b: BubbleView, now: number) {
  if (!b.active) return;
  const age = fx.bubbleAge(b.index, now),
    // It swells past its size and settles in the first sixth of a second.
    swell =
      age < BUBBLE_SWELL_MS
        ? 0.4 +
          0.6 * (age / BUBBLE_SWELL_MS) +
          0.25 * Math.sin((age / BUBBLE_SWELL_MS) * Math.PI)
        : 1,
    r = (BUBBLE_RADIUS + 0.6 * Math.sin(now / 210 + b.slot * 3)) * swell,
    color = TEAM[b.slot],
    light = TEAM_LIGHT[b.slot];
  for (const at of copies(map, b.x, b.y, BUBBLE_RADIUS + 8)) {
    g.beginPath();
    g.arc(at.x, at.y, r, 0, TAU);
    g.fillStyle = hexA(color, b.hard ? 0.34 : 0.14);
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = hexA(color, 0.2);
    g.stroke();
    g.lineWidth = b.hard ? 2.5 : 1.5;
    g.strokeStyle = b.hard ? light : color;
    g.stroke();

    if (b.hard) ring(g, at, r, color);
    g.beginPath();
    g.arc(at.x, at.y, r - 4, Math.PI * 1.05, Math.PI * 1.5);
    g.lineWidth = 1.5;
    g.strokeStyle = hexA(WHITE, 0.8);
    g.stroke();
    g.fillStyle = hexA(WHITE, 0.7);
    g.fillRect(at.x + r * 0.35, at.y + r * 0.4, 2, 2);
  }
}

function rider(
  { g, fx }: Layer,
  map: MapDef,
  view: WorldView,
  r: RiderView,
  now: number,
  local: boolean,
) {
  const frame = frameFor(r);
  if (r.zapped && !view.frozen) {
    // What is left of a zapped rider: a flicker where they stood, once the shards have flown.
    if (fx.zapAge(r.index, now) < 500) return;
    g.globalAlpha = 0.1 + 0.06 * Math.sin(now / 70);
    for (const at of copies(map, r.x, r.y, RIDER_RADIUS + 4))
      drawRider(g, frame, r.slot, at.x, at.y, r.facing);
    g.globalAlpha = 1;
    return;
  }
  const held = view.bubbles[r.index];
  for (const at of copies(map, r.x, r.y, RIDER_RADIUS + 8)) {
    tether(g, at, r, held);
    fuse(g, at, r, frame, now);
    drawRider(g, frame, r.slot, at.x, at.y, r.facing);
    if (local) marker(g, at, r, view, now);
  }
}

function ball(
  g: Paint,
  tail: Point[],
  map: MapDef,
  view: WorldView,
  now: number,
) {
  const b = view.ball;
  // In a goal the ball is gone, once the freeze that shows where it went in is over.
  if (!b.live && !view.frozen) {
    tail.length = 0;
    return;
  }
  const prev = tail[tail.length - 1];
  if (
    prev &&
    Math.abs(prev.x - b.x) + Math.abs(prev.y - b.y) > TAIL_RESET_DISTANCE
  )
    tail.length = 0;
  tail.push({ x: b.x, y: b.y });
  if (tail.length > TAIL) tail.shift();
  const tint = b.touch < 0 ? BALL : teamColor(b.touch);
  tail.forEach((at, i) => {
    if (i === tail.length - 1) return;
    const part = (i + 1) / tail.length;
    g.beginPath();
    g.arc(at.x, at.y, BALL_RADIUS * (0.3 + 0.6 * part), 0, TAU);
    g.fillStyle = hexA(tint, 0.16 * part);
    g.fill();
  });
  const turn = b.x / BALL_RADIUS;
  for (const at of copies(map, b.x, b.y, BALL_RADIUS + 6)) {
    paintBall(g, at, tint, turn);
    if (view.phase === "countdown") {
      g.beginPath();
      g.arc(at.x, at.y, BALL_RADIUS + 5 + 3 * Math.sin(now / 150), 0, TAU);
      g.lineWidth = 1;
      g.strokeStyle = hexA(BALL, 0.7);
      g.stroke();
    }
  }
}
export function createActors(g: Paint, fx: Effects) {
  /** Where the ball has just been, newest last: its tail. */
  const tail: { x: number; y: number }[] = [];

  const layer = { g, fx };
  return {
    draw(map: MapDef, view: WorldView, nowMs: number, localIndex: number) {
      for (const b of view.bubbles) bubble(layer, map, b, nowMs);
      ball(g, tail, map, view, nowMs);
      for (const r of view.riders)
        if (r.index !== localIndex) rider(layer, map, view, r, nowMs, false);
      // This device's rider last, so it is never hidden behind the others.
      for (const r of view.riders)
        if (r.index === localIndex) rider(layer, map, view, r, nowMs, true);
    },
    reset() {
      tail.length = 0;
    },
  };
}
