import { roundRect, type Art } from "./art.js";
import { type MapPoint } from "../game/data/cities/city.js";
import { CITY } from "../game/data/cities/index.js";
import { STREETS } from "../game/streets.js";
import {
  bounds,
  stepPoint,
  toScreen,
  type BoardView,
  type Camera,
  type Point,
} from "./layout.js";
import { FONT, OUTLINE } from "./board-style.js";
import { type StreetScene, type Walkers } from "./board-actors.js";

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width));
  canvas.height = Math.max(1, Math.ceil(height));
  return canvas;
}

/** While the picture is missing: a lawn with the streets drawn as roads and the buildings as labelled blocks. */
function drawPlaceholder(
  c: CanvasRenderingContext2D,
  scale: number,
  art: Art,
): void {
  c.fillStyle = "#8cc363";
  c.fillRect(0, 0, CITY.map.width * scale, CITY.map.height * scale);
  c.lineCap = "round";
  c.lineJoin = "round";
  for (const [width, color] of [
    [46, "#e9e1cf"],
    [36, "#5d6679"],
  ] as const) {
    c.lineWidth = width * scale;
    c.strokeStyle = color;
    for (const edge of CITY.edges) {
      const from = CITY.nodes.find((node) => node.id === edge.from)!.at,
        to = CITY.nodes.find((node) => node.id === edge.to)!.at;
      c.beginPath();
      for (const [k, [x, y]] of [from, ...edge.via, to].entries())
        if (k === 0) c.moveTo(x * scale, y * scale);
        else c.lineTo(x * scale, y * scale);
      c.stroke();
    }
  }
  for (const place of CITY.places) {
    const box = bounds(place.tap),
      asset = art.asset(`building-${place.id}`);
    c.fillStyle = asset?.color ?? "#9ab";
    c.strokeStyle = OUTLINE;
    c.lineWidth = Math.max(1.5, 3 * scale);
    roundRect(
      c,
      (box.x + box.w * 0.12) * scale,
      (box.y + box.h * 0.2) * scale,
      box.w * 0.76 * scale,
      box.h * 0.6 * scale,
      14 * scale,
    );
    c.fill();
    c.stroke();
  }
}

const pictureCache = new WeakMap<
  BoardView,
  { canvas: HTMLCanvasElement; key: string }
>();

/** The map scaled to the view (once per layout, and again when the picture loads). */
export function picture(
  view: BoardView,
  art: Art,
  ratio: number,
): HTMLCanvasElement {
  const image = art.image(CITY.map.art),
    key = `${ratio},${image ? 1 : 0}`,
    known = pictureCache.get(view);
  if (known && known.key === key) return known.canvas;
  const canvas = makeCanvas(view.mapWidth * ratio, view.mapHeight * ratio),
    c = canvas.getContext("2d")!;
  c.imageSmoothingEnabled = true;
  c.imageSmoothingQuality = "high";
  if (image)
    c.drawImage(
      image as unknown as CanvasImageSource,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  else drawPlaceholder(c, view.scale * ratio, art);
  pictureCache.set(view, { canvas, key });
  return canvas;
}

/** The street graph, the doors and the tap outlines over the picture, to check the tracing (`?debug-roads`). */
export function drawDebug(
  c: CanvasRenderingContext2D,
  view: BoardView,
  camera: Camera,
): void {
  const screen = (at: MapPoint) => toScreen(view, camera, at);
  c.save();
  c.lineWidth = 1.5;
  c.font = `700 11px ${FONT}`;
  for (const place of CITY.places) {
    trace(c, place.tap, screen);
    c.strokeStyle = "rgba(255, 64, 160, 0.9)";
    c.setLineDash([6, 4]);
    c.stroke();
    c.setLineDash([]);
  }
  for (const occluder of CITY.occluders) {
    trace(c, occluder.shape, screen);
    c.strokeStyle = "#ff3b30";
    c.stroke();
  }
  c.lineWidth = 3;
  c.strokeStyle = "rgba(255, 230, 0, 0.95)";
  STREETS.neighbours.forEach((around, step) => {
    const a = screen(stepPoint(step));
    for (const other of around)
      if (other > step) {
        const b = screen(stepPoint(other));
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
      }
  });
  STREETS.points.forEach((point, step) => {
    const p = screen(point),
      node = step < CITY.nodes.length;
    c.beginPath();
    c.arc(p.x, p.y, node ? 5 : 2.5, 0, Math.PI * 2);
    c.fillStyle = node ? "#1e90ff" : "#ffe600";
    c.fill();
    c.strokeStyle = "#000";
    c.lineWidth = 1;
    c.stroke();
  });
  c.textAlign = "left";
  c.textBaseline = "bottom";
  CITY.places.forEach((place, index) => {
    const p = screen(stepPoint(STREETS.doors[index]!));
    c.beginPath();
    c.arc(p.x, p.y, 6, 0, Math.PI * 2);
    c.fillStyle = "#ff3b30";
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = "#000";
    c.strokeText(place.id, p.x + 7, p.y - 4);
    c.fillStyle = "#fff";
    c.fillText(place.id, p.x + 7, p.y - 4);
  });
  c.restore();
}

/** Trace a closed region in screen coordinates. The caller chooses stroke or clip. */
function trace(
  c: CanvasRenderingContext2D,
  shape: readonly MapPoint[],
  project: (p: MapPoint) => Point,
) {
  c.beginPath();
  for (const [k, point] of shape.entries()) {
    const p = project(point);
    if (k === 0) c.moveTo(p.x, p.y);
    else c.lineTo(p.x, p.y);
  }
  c.closePath();
}

export function drawForeground(
  { context, view, camera, size }: StreetScene,
  walkers: Walkers,
  map: HTMLCanvasElement,
) {
  // The parts of the picture in front of the streets, over the walkers behind them.
  for (const occluder of CITY.occluders) {
    const box = bounds(occluder.shape),
      top = toScreen(view, camera, [box.x, box.y]);
    const covered = walkers.some(
      (walker) =>
        walker.ground < occluder.base &&
        walker.at.x + size * 0.4 > top.x &&
        walker.at.x - size * 0.4 < top.x + box.w * view.scale &&
        walker.at.y > top.y &&
        walker.at.y - size < top.y + box.h * view.scale,
    );
    if (!covered) continue;
    context.save();
    trace(context, occluder.shape, (point) => toScreen(view, camera, point));
    context.clip();
    context.drawImage(map, camera.x, camera.y, view.mapWidth, view.mapHeight);
    context.restore();
  }
}
