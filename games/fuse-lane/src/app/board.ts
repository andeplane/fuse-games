import { type BoardPlace, type BoardPlayer } from "./presenter.js";
import {
  drawBurst,
  drawCloudShadows,
  drawDaylight,
  drawGlints,
  glints,
} from "./ambience.js";
import { type BoardView, type Camera } from "./layout.js";
import { type Art } from "./art.js";
import { drawDebug, drawForeground, picture } from "./board-map.js";
import { drawGlow, drawLabels } from "./board-labels.js";
import {
  drawMarker,
  drawPaths,
  drawWalker,
  positionWalkers,
} from "./board-actors.js";
export { FONT, labelFont } from "./board-style.js";

/**
 * The city on a 2D canvas: the city's map picture (Fusetown, the harbour town) covering the board, with the game laid
 * over it: a glow on the place you are in, walking to or pointing at, every player walking the streets (or waiting in
 * front of the place they are in), the parts of the picture that stand in front of the streets, and the places' name
 * labels. The picture is scaled once per layout into an offscreen canvas; each frame blits it at the camera and draws
 * the rest on top. The geometry is `layout.ts`; this file only draws.
 */
export interface BoardFrame {
  places: BoardPlace[];
  players: BoardPlayer[];
  /** Each player's step in the frame before, to walk smoothly between log ticks. */
  before: ReadonlyMap<string, number>;
  /** How far from the frame before to this one, 0..1. */
  fraction: number;
  /** Seconds since the page opened: walk cycles and pulses. */
  time: number;
  /** A place to outline (the pointer is over it). */
  hover: number;
  /** The share of this device's player's hours left, 0..1, for the week's light (leave out: plain daylight). */
  daylight?: number;
  /** The players who just walked into a place, and how many seconds ago. */
  arrivals?: readonly { id: string; age: number }[];
}

export interface BoardOptions {
  /** Draw the street graph, the doors and the tap outlines over the picture (`?debug-roads`). */
  debug?: boolean;
  /** Reduced motion: no drifting clouds or twinkling water, and the way you walk stands still. */
  calm?: boolean;
}

const GLINTS = glints();

/** An avatar's height in map px. */
const AVATAR = 56;

export function drawBoard(
  context: CanvasRenderingContext2D,
  view: BoardView,
  camera: Camera,
  frame: BoardFrame,
  art: Art,
  ratio = 1,
  options: BoardOptions = {},
): void {
  const map = picture(view, art, ratio);
  context.clearRect(0, 0, view.width, view.height);
  context.drawImage(map, camera.x, camera.y, view.mapWidth, view.mapHeight);
  if (!options.calm) drawGlints(context, view, camera, GLINTS, frame.time);

  for (const place of frame.places)
    if (place.here || place.dest || place.index === frame.hover)
      drawGlow(context, view, camera, place, frame.time);

  // The walkers, back to front.
  const size = Math.max(28, AVATAR * view.scale);
  const scene = { context, view, camera, frame, size };
  const walkers = positionWalkers(scene);
  drawPaths(scene, walkers, options.calm);
  for (const walker of walkers)
    drawWalker(context, art, walker, { size, time: frame.time });

  drawForeground(scene, walkers, map);
  for (const arrival of frame.arrivals ?? []) {
    const walker = walkers.find((one) => one.player.id === arrival.id);
    if (walker)
      drawBurst(
        context,
        walker.at,
        arrival.age,
        walker.player.color,
        view.scale,
      );
  }
  if (!options.calm) drawCloudShadows(context, view, camera, frame.time);
  if (frame.daylight !== undefined) drawDaylight(context, view, frame.daylight);

  if (options.debug) drawDebug(context, view, camera);
  // Labels on top, except on a picture too small to read (the menu's), and your marker over everything.
  if (view.scale >= 0.42)
    drawLabels(context, view, camera, frame.places, frame.hover);
  for (const walker of walkers)
    if (walker.player.you)
      drawMarker(context, walker.player, walker.at, size, frame.time);
}
