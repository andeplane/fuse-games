import { createBoardInput } from "./board-input.js";
import { startTownFrames } from "./animate-town.js";
import { CITY, PLACES } from "../game/index.js";
import { FONT, labelFont } from "./board.js";
import {
  boardView,
  centreOn,
  SHORT,
  toMap,
  type BoardView,
  type Camera,
  type Insets,
  type LabelSize,
  type Rect,
} from "./layout.js";
import type { TownScreen } from "./screen.js";
export function createBoardViewport(town: TownScreen) {
  // ---- the board, drawn every animation frame from the two newest frames ----
  let view: BoardView | undefined,
    viewKey = "",
    camera: Camera | undefined,
    labels: LabelSize[] = [],
    ratio = 1,
    hover = -1,
    running = true,
    insets: Insets = { top: 0, bottom: 0, left: 0, right: 0 };
  /** The camera follows this device's player until a drag; a new walk or a new turn picks them up again. */
  let follow = true,
    followKey = "",
    lastFrame = 0;
  /** The pointer that is down on the board: where it went down and where the camera was, and whether it dragged. */
  let press:
    | { id: number; x: number; y: number; camera: Camera; dragged: boolean }
    | undefined;
  /** The screen edges the HUD covers: its pieces in the top half push the board down, those in the bottom half up. */
  const measureInsets = (box: DOMRect): Insets => {
    if (town.status.hud.classList.contains("bare") && view) return insets;
    let top = 0,
      bottom = 0;
    for (const child of town.status.hud.children) {
      const rect = child.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const middle = (rect.top + rect.bottom) / 2 - box.top;
      if (middle < box.height / 2) top = Math.max(top, rect.bottom - box.top);
      else bottom = Math.max(bottom, box.bottom - rect.top);
    }
    return {
      top: Math.round(top + 6),
      bottom: Math.round(bottom + 6),
      left: 0,
      right: 0,
    };
  };
  const setRect = (rect: Rect, prefix: string) => {
    town.surface.game.style.setProperty(
      `--${prefix}-x`,
      `${Math.round(rect.x)}px`,
    );
    town.surface.game.style.setProperty(
      `--${prefix}-y`,
      `${Math.round(rect.y)}px`,
    );
    town.surface.game.style.setProperty(
      `--${prefix}-w`,
      `${Math.round(rect.w)}px`,
    );
    town.surface.game.style.setProperty(
      `--${prefix}-h`,
      `${Math.round(rect.h)}px`,
    );
  };
  /** The labels' half sizes in map px, so a tap on a name label opens its place. */
  const measureLabels = (next: BoardView): LabelSize[] => {
    const font = labelFont(next);
    town.surface.context.font = `800 ${font}px ${FONT}`;
    return PLACES.map((place) => ({
      w:
        (town.surface.context.measureText(place.name).width + font * 1.2) /
        2 /
        next.scale,
      h: (font * 1.7) / 2 / next.scale,
    }));
  };
  const resize = () => {
    const box = town.surface.game.getBoundingClientRect();
    ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(box.width)),
      height = Math.max(1, Math.round(box.height));
    insets = measureInsets(box);
    const key = [width, height, ratio, insets.top, insets.bottom].join(",");
    if (key === viewKey && view) return;
    viewKey = key;
    town.surface.canvas.width = width * ratio;
    town.surface.canvas.height = height * ratio;
    town.surface.canvas.style.width = `${width}px`;
    town.surface.canvas.style.height = `${height}px`;
    const before = view;
    view = boardView(width, height, CITY.map, insets);
    // Keep the middle of the screen on the same spot of the map.
    if (before && camera)
      camera = centreOn(
        view,
        toMap(
          before,
          camera,
          before.free.x + before.free.w / 2,
          before.free.y + before.free.h / 2,
        ),
      );
    labels = measureLabels(view);
    town.surface.game.classList.toggle("compact", view.compact);
    // A short screen has no room for rival chips in its corners.
    town.surface.game.classList.toggle(
      "short",
      !view.compact && view.height < SHORT,
    );
    setRect(view.panel, "panel");
    setRect(view.free, "free");
  };
  return {
    get follow() {
      return follow;
    },
    set follow(value: typeof follow) {
      follow = value;
    },
    get view() {
      return view;
    },
    get camera() {
      return camera;
    },
    set camera(value: typeof camera) {
      camera = value;
    },
    get labels() {
      return labels;
    },
    get press() {
      return press;
    },
    set press(value: typeof press) {
      press = value;
    },
    get hover() {
      return hover;
    },
    set hover(value: typeof hover) {
      hover = value;
    },
    get followKey() {
      return followKey;
    },
    set followKey(value: typeof followKey) {
      followKey = value;
    },
    get running() {
      return running;
    },
    set running(value: typeof running) {
      running = value;
    },
    resize,
    get lastFrame() {
      return lastFrame;
    },
    set lastFrame(value: typeof lastFrame) {
      lastFrame = value;
    },
    get ratio() {
      return ratio;
    },
  };
}

/** Install pointer handling before the first scheduled frame can read the camera. */
export function attachBoard(town: TownScreen) {
  const pointer = createBoardInput(town);
  startTownFrames(town);
  return pointer;
}
