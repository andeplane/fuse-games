/**
 * The camera: a fixed art-pixel viewport scaled by a whole number of device pixels, its position over the map, and
 * the mapping from a pointer on the page back to an art pixel and a map tile. Pure arithmetic, no DOM.
 */

import { TILE_PX } from "../engine/view.js";
import type { MapGrid } from "./renderer.js";

export interface Display {
  readonly cssW: number;
  readonly cssH: number;
  readonly dpr: number;
}

/** Art pixels the viewport aims to show from top to bottom; the scale is the largest integer that keeps at least this. */
export const TARGET_ROWS = 300;
/** The rows a zoom may ask for: in to 150 (twice the default scale), out to 1200 (a big map at about 1×). */
export const MIN_ROWS = 150,
  MAX_ROWS = 1200;

/** The rows asked for after zooming by `factor` (above 1 closer). */
export function zoomRows(rows: number, factor: number): number {
  return Math.min(MAX_ROWS, Math.max(MIN_ROWS, rows / factor));
}
/** CSS pixels from the board's edge where a resting mouse pans the camera. */
export const EDGE = 18;
/** CSS pixels per second the edge pan moves. */
export const PAN_SPEED = 720;

export interface Viewport {
  /** Art pixels shown. */
  w: number;
  h: number;
  /** Device pixels per art pixel (a whole number). */
  scale: number;
}

/**
 * The viewport for a box of `cssW` × `cssH` CSS pixels at `dpr` device pixels per CSS pixel: the largest whole scale
 * that still shows `rows` art rows (at least 1), filling the box but never wider or taller than the map.
 */
export function fitViewport(
  { cssW, cssH, dpr }: Display,
  grid: MapGrid,
  rows = TARGET_ROWS,
): Viewport {
  const devW = Math.max(1, Math.floor(cssW * dpr)),
    devH = Math.max(1, Math.floor(cssH * dpr));
  const scale = Math.max(1, Math.floor(devH / rows));
  return {
    w: Math.min(grid.width * TILE_PX, Math.max(1, Math.floor(devW / scale))),
    h: Math.min(grid.height * TILE_PX, Math.max(1, Math.floor(devH / scale))),
    scale,
  };
}

/** The camera's top-left kept inside the map (a viewport as large as the map sits at 0). Whole art pixels. */
export function clampCamera(
  x: number,
  y: number,
  view: Viewport,
  grid: MapGrid,
): { x: number; y: number } {
  const clamp = (v: number, max: number) =>
    Math.round(Math.min(Math.max(0, max), Math.max(0, v)));
  return {
    x: clamp(x, grid.width * TILE_PX - view.w),
    y: clamp(y, grid.height * TILE_PX - view.h),
  };
}

/** The art pixel under a point `dx`, `dy` CSS pixels from the board's top-left. */
export function screenToArt(
  dx: number,
  dy: number,
  camera: { x: number; y: number },
  view: Viewport,
  dpr: number,
): { x: number; y: number } {
  return {
    x: camera.x + Math.floor((dx * dpr) / view.scale),
    y: camera.y + Math.floor((dy * dpr) / view.scale),
  };
}

/** The tile holding art pixel (x, y), or undefined off the map. */
export function artToTile(
  { x, y }: { x: number; y: number },
  { width, height }: MapGrid,
): { x: number; y: number } | undefined {
  const tx = Math.floor(x / TILE_PX),
    ty = Math.floor(y / TILE_PX);
  return tx >= 0 && ty >= 0 && tx < width && ty < height
    ? { x: tx, y: ty }
    : undefined;
}

/** The edge-pan direction (each −1, 0 or 1) for a CSS pixel position relative to the board. */
export function edgePan(
  point: { x: number; y: number },
  board: { width: number; height: number },
  edge = EDGE,
): { x: number; y: number } {
  const axis = (v: number, size: number) =>
    v < 0 || v > size ? 0 : v < edge ? -1 : v > size - edge ? 1 : 0;
  return { x: axis(point.x, board.width), y: axis(point.y, board.height) };
}

/** The camera centred on a minimap click at fractions `fx`, `fy` of the map, kept inside the map. */
export function centreOn(
  fx: number,
  fy: number,
  view: Viewport,
  grid: MapGrid,
): { x: number; y: number } {
  return clampCamera(
    fx * (grid.width * TILE_PX) - view.w / 2,
    fy * (grid.height * TILE_PX) - view.h / 2,
    view,
    grid,
  );
}

/** The camera's box over the map in fractions of its width and height, for the minimap's rectangle. */
export function cameraBox(
  camera: { x: number; y: number },
  view: Viewport,
  grid: MapGrid,
) {
  const mapW = grid.width * TILE_PX,
    mapH = grid.height * TILE_PX;
  return {
    x: camera.x / mapW,
    y: camera.y / mapH,
    w: Math.min(1, view.w / mapW),
    h: Math.min(1, view.h / mapH),
  };
}
