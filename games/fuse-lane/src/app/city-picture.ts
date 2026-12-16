import { el } from "fuse-ui";
import { CITY, PLACES } from "../game/index.js";
import { drawBoard } from "./board.js";
import { boardView, centreOn } from "./layout.js";
import { art } from "./page-services.js";

/** A still picture of the city for the menu: the board with nobody on it, redrawn while its pictures load. */
export function cityPicture(): HTMLElement {
  const frame = el("div", "", "fl-city"),
    canvas = el("canvas");
  canvas.setAttribute("aria-hidden", "true");
  frame.append(canvas);
  const places = PLACES.map((place, index) => ({
    index,
    id: place.id,
    name: place.name,
    hours: 0,
    here: false,
    dest: false,
    work: false,
  }));
  const paint = () => {
    const box = frame.getBoundingClientRect();
    if (box.width < 10 || box.height < 10) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(box.width * ratio);
    canvas.height = Math.round(box.height * ratio);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const view = boardView(box.width, box.height, CITY.map, undefined, false);
    drawBoard(
      context,
      view,
      centreOn(view, [CITY.map.width / 2, CITY.map.height / 2]),
      {
        places,
        players: [],
        before: new Map(),
        fraction: 1,
        time: 0,
        hover: -1,
      },
      art,
      ratio,
    );
  };
  for (const ms of [0, 250, 800, 2000, 4000]) setTimeout(paint, ms);
  return frame;
}
