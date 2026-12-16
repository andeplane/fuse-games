import { bounds, toScreen, type BoardView, type Camera } from "./layout.js";
import { type BoardPlace } from "./presenter.js";
import { CITY } from "../game/data/cities/index.js";
import { roundRect } from "./art.js";
import { FONT, INK, OUTLINE, labelFont } from "./board-style.js";

/** A glow round a place's building: green inside, pulsing amber on the way, white under the pointer. */
export function drawGlow(
  c: CanvasRenderingContext2D,
  view: BoardView,
  camera: Camera,
  place: BoardPlace,
  time: number,
): void {
  const box = bounds(CITY.places[place.index]!.tap);
  const at = toScreen(view, camera, [box.x, box.y]),
    w = box.w * view.scale,
    h = box.h * view.scale;
  const pulse = place.dest ? 0.5 + 0.5 * Math.sin(time * 5) : 1;
  const color = place.here
    ? "46, 204, 113"
    : place.dest
      ? "255, 196, 61"
      : "255, 255, 255";
  c.save();
  roundRect(c, at.x, at.y, w, h, Math.min(w, h) * 0.12);
  c.fillStyle = `rgba(${color}, ${0.1 + 0.08 * pulse})`;
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = `rgba(${color}, ${0.6 + 0.4 * pulse})`;
  c.shadowColor = `rgb(${color})`;
  c.shadowBlur = 14;
  c.stroke();
  c.restore();
}

const hoursText = (value: number) => {
  const rounded = Math.round(value * 2) / 2;
  return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}h`;
};

/** The places' name labels: white pills with an ink outline (green inside, amber on the way, the walk on hover). */
export function drawLabels(
  c: CanvasRenderingContext2D,
  view: BoardView,
  camera: Camera,
  places: readonly BoardPlace[],
  hover: number,
): void {
  const font = labelFont(view);
  const plate = `800 ${font}px ${FONT}`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const style = { view, camera, font, plate, hover };
  for (const place of places) drawLabel(c, place, style);
}

function drawLabel(
  c: CanvasRenderingContext2D,
  place: BoardPlace,
  {
    view,
    camera,
    font,
    plate,
    hover,
  }: {
    view: BoardView;
    camera: Camera;
    font: number;
    plate: string;
    hover: number;
  },
): void {
  const at = toScreen(view, camera, CITY.places[place.index]!.label);
  const name =
    place.index === hover && place.hours > 0
      ? `${place.name} · ${hoursText(place.hours)}`
      : place.name;
  c.font = plate;
  const tw = c.measureText(name).width + font * 1.2,
    th = font * 1.7;
  if (
    at.x + tw / 2 < 0 ||
    at.x - tw / 2 > view.width ||
    at.y + th < 0 ||
    at.y - th > view.height
  )
    return;
  c.save();
  c.shadowColor = "rgba(20, 30, 50, 0.3)";
  c.shadowBlur = 5;
  c.shadowOffsetY = 1.5;
  roundRect(c, at.x - tw / 2, at.y - th / 2, tw, th, th / 2);
  c.fillStyle = place.here ? "#2ecc71" : place.dest ? "#ffc43d" : "#fffdf6";
  c.fill();
  c.restore();
  roundRect(c, at.x - tw / 2, at.y - th / 2, tw, th, th / 2);
  c.lineWidth = 1.5;
  c.strokeStyle = OUTLINE;
  c.stroke();
  c.fillStyle = INK;
  c.fillText(name, at.x, at.y + 0.5);
  if (place.work) {
    const bx = at.x + tw / 2 - 2,
      by = at.y - th / 2 - 2;
    c.beginPath();
    c.arc(bx, by, font * 0.72, 0, Math.PI * 2);
    c.fillStyle = "#ffc43d";
    c.fill();
    c.lineWidth = 1.5;
    c.strokeStyle = OUTLINE;
    c.stroke();
    c.fillStyle = INK;
    c.font = `900 ${font * 0.8}px ${FONT}`;
    c.fillText("W", bx, by + 0.5);
  }
}
