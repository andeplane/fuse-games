import {
  route,
  standingPoints,
  stepPoint,
  toScreen,
  type BoardView,
  type Camera,
  type Point,
  walkerAt,
} from "./layout.js";
import { type Art } from "./art.js";
import { FONT, INK } from "./board-style.js";
import { type BoardPlayer } from "./presenter.js";
import { type BoardFrame } from "./board.js";
import { STREETS, doorOf } from "../game/streets.js";
import { drawRoute } from "./ambience.js";

/** A soft dark patch right under something standing on the ground. */
function contactShadow(
  context: CanvasRenderingContext2D,
  { x, y }: Point,
  { rx, ry, alpha }: { rx: number; ry: number; alpha: number },
): void {
  context.save();
  context.translate(x, y);
  context.scale(1, ry / rx);
  const gradient = context.createRadialGradient(0, 0, 0, 0, 0, rx);
  gradient.addColorStop(0, `rgba(20, 30, 40, ${alpha})`);
  gradient.addColorStop(1, "rgba(20, 30, 40, 0)");
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(0, 0, rx, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

/** One walker: an avatar sprite (or a disc with an initial) and a coloured ring at the feet. */
export function drawWalker(
  c: CanvasRenderingContext2D,
  art: Art,
  { player, at, walking, left }: Walkers[number],
  { size, time }: { size: number; time: number },
): void {
  const id = `avatar-${player.avatar}-${walking ? "walk" : "idle"}`;
  contactShadow(c, at, { rx: size * 0.3, ry: size * 0.11, alpha: 0.45 });
  c.save();
  c.strokeStyle = player.color;
  c.lineWidth = player.you ? 3 : 2;
  c.beginPath();
  c.ellipse(at.x, at.y, size * 0.27, size * 0.1, 0, 0, Math.PI * 2);
  c.stroke();
  if (player.done) c.globalAlpha = 0.6;
  if (art.image(id)) {
    if (left) {
      c.translate(at.x, 0);
      c.scale(-1, 1);
      c.translate(-at.x, 0);
    }
    art.draw(c, id, at.x, at.y, size, Math.floor(time * 6));
  } else {
    const r = size * 0.32,
      bob = walking ? Math.abs(Math.sin(time * 10)) * r * 0.25 : 0;
    c.beginPath();
    c.arc(at.x, at.y - r - bob, r, 0, Math.PI * 2);
    c.fillStyle = player.color;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = "#fff";
    c.stroke();
    c.fillStyle = INK;
    c.font = `800 ${r}px ${FONT}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText((player.name[0] ?? "?").toUpperCase(), at.x, at.y - r - bob + 1);
  }
  c.restore();
}

/** The marker over this device's player: drawn last, so no label hides it. */
export function drawMarker(
  c: CanvasRenderingContext2D,
  player: BoardPlayer,
  at: Point,
  size: number,
  time: number,
): void {
  const y = at.y - size * 1.02 + Math.sin(time * 4) * 2;
  c.save();
  c.beginPath();
  c.moveTo(at.x - 7, y - 9);
  c.lineTo(at.x + 7, y - 9);
  c.lineTo(at.x, y);
  c.closePath();
  c.fillStyle = player.color;
  c.shadowColor = "rgba(0,0,0,0.3)";
  c.shadowBlur = 4;
  c.shadowOffsetY = 2;
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = "#fff";
  c.stroke();
  c.restore();
}

export interface StreetScene {
  context: CanvasRenderingContext2D;
  view: BoardView;
  camera: Camera;
  frame: BoardFrame;
  size: number;
}

export function positionWalkers({ view, camera, frame, size }: StreetScene) {
  const moves = frame.players.map((player) => {
    const before = frame.before.get(player.id) ?? player.pos;
    return {
      before,
      ...walkerAt(
        before,
        player.pos,
        player.dest >= 0 ? player.dest : player.inside,
        frame.fraction,
      ),
    };
  });
  const spots = standingPoints(
    frame.players.map((player, index) => ({
      at: moves[index]!.at,
      step: player.pos,
      inside: player.inside,
    })),
    (size * 0.55) / view.scale,
  );
  return frame.players
    .map((player, index) => ({
      player,
      ground: spots[index]![1],
      at: toScreen(view, camera, spots[index]!),
      walking:
        player.inside < 0 &&
        player.dest >= 0 &&
        moves[index]!.before !== player.pos,
      left: moves[index]!.facing < 0,
      moving: moves[index]!.at,
    }))
    .sort(
      (a, b) =>
        a.ground - b.ground || Number(a.player.you) - Number(b.player.you),
    );
}

export type Walkers = ReturnType<typeof positionWalkers>;

export function drawPaths(
  { context, view, camera, frame }: StreetScene,
  walkers: Walkers,
  calm: boolean | undefined,
) {
  // The way you are walking: from where you are now, along the rest of the streets, to the door.
  for (const walker of walkers) {
    const player = walker.player;
    if (!player.you || player.dest < 0 || player.inside >= 0) continue;
    const steps =
      route(player.pos, doorOf(player.dest), player.dest, STREETS.size) ?? [];
    drawRoute(
      context,
      [
        toScreen(view, camera, walker.moving),
        ...steps.map((step) => toScreen(view, camera, stepPoint(step))),
      ],
      player.color,
      view.scale,
      frame.time,
      calm,
    );
  }
}
