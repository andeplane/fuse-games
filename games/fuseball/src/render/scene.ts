import { fitPlayViewport } from "fuse-ui";
import type { WorldView } from "../engine/view.js";
import {
  RIDER_RADIUS,
  VIEW_H,
  VIEW_W,
  mapOf,
  type MapDef,
} from "../engine/view-kit.js";
import { createEffects, type Cue } from "./effects.js";
import { createHud } from "./hud.js";
import { INK } from "./palette.js";
import { type Paint } from "./sprites.js";
import { drawArena, clipStage } from "./arena.js";
import { createActors } from "./actors.js";

export { guarded } from "./gadgets.js";
export { copies, solidCopies } from "./wrap.js";

/**
 * Draws one frame of a Fuseball match on a 2D canvas: the arena, the riders, their bubbles and the ball, the
 * effects and the lettering, on a 640×360 screen scaled to fit the canvas and centred in it. A duel's arena fills
 * that screen. A team arena is bigger, and is seen through a camera: the whole of it where that leaves the riders
 * big enough to read (a desktop, a TV), and otherwise (a phone) a closer view that keeps this device's rider and the
 * ball in frame.
 *
 * It keeps no loop, timer or physics of its own: the app calls `draw` from its frame callback with the view to
 * show (usually `blend` of the last two) and the wall clock, and everything cosmetic here — particles, the ball's
 * tail, the shake — moves only as far as that clock says. Nothing here feeds back into the match.
 */
export interface SceneCanvas {
  width: number;
  height: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
  getContext(kind: "2d"): Paint | null;
}
export interface SceneOptions {
  /** A phone's canvas occupies the stage; the arena stays at its uniform contained scale. */
  fullStage?: () => boolean;
  /** Device pixels per CSS pixel; the window's unless given. */
  pixelRatio?: () => number;
  /** Where the effects' scatter comes from; `Math.random` unless given. */
  random?: () => number;
  /** No shake and a gentler goal flash. */
  reducedMotion?: boolean;
}
export interface Scene {
  /** Fits the canvas's backing store to its CSS box and the pixel ratio. `draw` does it too when the box changes. */
  resize(): void;
  /**
   * Draws `view` at wall time `nowMs`. `localSlot` is this device's side, or −1 for a watcher or a shared screen;
   * `names` replaces CYAN and MAGENTA on the winner's banner; `localIndex` is this device's rider's place among the
   * riders (its side when left out, which is its place in a duel). Returns what happened since the last frame, for
   * the app's sounds.
   */
  draw(
    view: WorldView,
    nowMs: number,
    localSlot: 0 | 1 | -1,
    names?: readonly [string, string],
    localIndex?: number,
  ): readonly Cue[];
  /** Forgets every effect; `draw` does nothing afterwards. */
  destroy(): void;
}

const MAX_RATIO = 3;

/** The scale and offset that fit the 640×360 field inside a `width`×`height` canvas, centred. */
export function letterbox(
  width: number,
  height: number,
): { scale: number; x: number; y: number } {
  if (width < 0 || height < 0) return { scale: 0, x: width / 2, y: height / 2 };
  return fitPlayViewport(width, height, VIEW_W, VIEW_H);
}

/** What the camera shows: the arena point at the middle of the screen, and screen pixels per arena pixel. */
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}
/** Riders drawn smaller than this many CSS pixels across are too small to play: the camera moves in. */
export const MIN_RIDER_CSS = 16;
/** Room kept round the rider and the ball in a close view, in arena pixels. */
const FRAME_MARGIN = 90,
  /** How fast the camera closes on where it wants to be: most of the way in this many seconds. */
  CAMERA_EASE_S = 0.22;

/**
 * Where the camera wants to be. `cssScale` is CSS pixels per screen pixel, and `local` this device's rider's place
 * (−1 for none).
 *
 * An arena no bigger than the screen is shown whole at its own size, as a duel always was. A bigger one is shown
 * whole too when its riders stay at least `MIN_RIDER_CSS` across, or when this device has no rider to follow.
 * Otherwise the view closes in on the box round this device's rider and the ball, as far as full size, and stays
 * inside the arena.
 */
export function cameraFor(
  map: Pick<MapDef, "w" | "h"> & Partial<Pick<MapDef, "wrapX" | "wrapY">>,
  view: Pick<WorldView, "riders" | "ball" | "frozen">,
  local: number,
  cssScale: number,
): Camera {
  const whole = Math.min(1, VIEW_W / map.w, VIEW_H / map.h),
    centre = { x: map.w / 2, y: map.h / 2, zoom: whole },
    me = view.riders[local];
  if (!me || RIDER_RADIUS * 2 * whole * cssScale >= MIN_RIDER_CSS)
    return centre;
  const seen = view.ball.live || view.frozen ? view.ball : me,
    // A ball that is nearer across a seam cannot share a frame with the rider: the frame stays on the rider.
    ball = {
      x: map.wrapX && Math.abs(seen.x - me.x) > map.w / 2 ? me.x : seen.x,
      y: map.wrapY && Math.abs(seen.y - me.y) > map.h / 2 ? me.y : seen.y,
    },
    wide = Math.abs(ball.x - me.x) + 2 * FRAME_MARGIN,
    tall = Math.abs(ball.y - me.y) + 2 * FRAME_MARGIN,
    zoom = Math.max(whole, Math.min(1, VIEW_W / wide, VIEW_H / tall)),
    hold = (at: number, size: number, screen: number) => {
      const half = screen / zoom / 2;
      return half * 2 >= size
        ? size / 2
        : Math.max(half, Math.min(size - half, at));
    };
  return {
    x: hold((me.x + ball.x) / 2, map.w, VIEW_W),
    y: hold((me.y + ball.y) / 2, map.h, VIEW_H),
    zoom,
  };
}

export function createScene(
  canvas: SceneCanvas,
  options: SceneOptions = {},
): Scene {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Fuseball needs a 2D canvas");
  const g: Paint = context;
  const ratioOf =
    options.pixelRatio ??
    (() => (typeof devicePixelRatio === "number" ? devicePixelRatio : 1));
  const fx = createEffects(options),
    hud = createHud();
  let fit = letterbox(canvas.width, canvas.height),
    box: { w: number; h: number; ratio: number } | undefined,
    dead = false;
  /** Where the camera is, eased towards where it wants to be; undefined until the first frame of an arena. */
  let camera: (Camera & { map: MapDef; at: number }) | undefined;
  const look = (
    map: MapDef,
    view: WorldView,
    local: number,
    now: number,
  ): Camera => {
    const ratio = box?.ratio ?? 1,
      want = cameraFor(map, view, local, fit.scale / ratio);
    if (!camera || camera.map !== map || options.reducedMotion)
      camera = { ...want, map, at: now };
    else {
      const k =
        1 - Math.exp(-Math.max(0, now - camera.at) / 1000 / CAMERA_EASE_S);
      camera.x += (want.x - camera.x) * k;
      camera.y += (want.y - camera.y) * k;
      camera.zoom += (want.zoom - camera.zoom) * k;
      camera.at = now;
    }
    return camera;
  };

  const resize = () => {
    const ratio = Math.max(1, Math.min(MAX_RATIO, ratioOf() || 1)),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    box = { w, h, ratio };
    // A canvas that is not laid out keeps the size it was given.
    if (w > 0 && h > 0) {
      const width = Math.max(1, Math.round(w * ratio)),
        height = Math.max(1, Math.round(h * ratio));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
    }
    fit = letterbox(canvas.width, canvas.height);
  };

  const actors = createActors(g, fx);
  const fitted = () =>
    box &&
    box.w === canvas.clientWidth &&
    box.h === canvas.clientHeight &&
    box.ratio === Math.max(1, Math.min(MAX_RATIO, ratioOf() || 1));
  return {
    resize,
    draw(view, nowMs, localSlot, names, localIndex = localSlot) {
      if (dead) return [];
      if (!fitted()) resize();
      const found = fx.update(view, nowMs),
        map = mapOf(view.mapId, view.seed),
        shake = fx.shake();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.fillStyle = INK;
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.save();
      g.setTransform(fit.scale, 0, 0, fit.scale, fit.x, fit.y);

      clipStage(g, map, fit, options);
      g.save();
      g.translate(shake.x, shake.y);
      // The camera: the arena point it looks at goes to the middle of the screen.
      const eye = look(map, view, localIndex, nowMs);
      g.translate(VIEW_W / 2, VIEW_H / 2);
      g.scale(eye.zoom, eye.zoom);
      g.translate(-eye.x, -eye.y);

      drawArena(g, map, view, nowMs);
      fx.drawBehind(g);
      actors.draw(map, view, nowMs, localIndex);
      fx.drawFront(g);
      g.restore();
      fx.drawOverlay(g);
      hud.draw(g, view, nowMs, localSlot, names);
      g.restore();
      return found;
    },
    destroy() {
      dead = true;
      actors.reset();
      camera = undefined;
      fx.reset();
      hud.reset();
    },
  };
}
