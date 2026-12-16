import type { WorldView } from "../engine/view.js";
import {
  BALL_RADIUS,
  BODY_RADIUS,
  COURT_H,
  COURT_W,
  SAND_Y,
  STEPS_PER_SECOND,
} from "../engine/view-kit.js";
import { INK, sideColor } from "./palette.js";
import { createJelly } from "./jelly.js";
import { teamLabels, huesOf, courtTeams } from "./scene-teams.js";
import { Effects } from "./effects.js";
import { type Cue, advanced, cuesBetween, outcomeCuesBetween } from "./cues.js";
import { drawBall, drawBallMarker, type TrailPoint } from "./ball.js";
import { drawPlayers } from "./players.js";
import { drawCourt, drawNet, drawShadow } from "./court.js";
import { drawHud } from "./scoreboard.js";

/**
 * Draws one frame of a Fuse Volley match on a 2D canvas: the beach, the net, the jelly blobs and the ball, the effects
 * and the scoreboard, on the court (800×600, 1400×600 two a side and three teams of two, 2000×600 three a side) scaled
 * to fit the canvas and centred in it. Three teams of two, each team keeps its colour on either side, and the waiting
 * team stands small on a bench at the top, between the scores.
 *
 * It keeps no loop, timer or physics of its own: the app calls `draw` from its frame callback with the view to show
 * and the wall clock, and everything cosmetic here (the jelly, particles, the ball's trail, the shake) moves only as
 * far as that clock says. Nothing here feeds back into the match. The generated art is optional: anything missing is
 * drawn procedurally, so tests and a failed download still show a playable court.
 */
export interface SceneArt {
  court?: CanvasImageSource;
  /** By team colour: cyan, pink and (three teams of two) lime. */
  blobs?: readonly (CanvasImageSource | undefined)[];
  ball?: CanvasImageSource;
}
export interface SceneCanvas {
  width: number;
  height: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
  getContext(kind: "2d"): CanvasRenderingContext2D | null;
}
export interface SceneOptions {
  /** Continue the beach scenery around the court on the full-screen phone stage. */
  fullCourt?: () => boolean;
  /** Device pixels per CSS pixel; the window's unless given. */
  pixelRatio?: () => number;
  /** Where the effects' scatter comes from; `Math.random` unless given. */
  random?: () => number;
  /** No shake and calmer banners. */
  reducedMotion?: boolean;
  /** The art loaded so far; asked every frame, so images that arrive late are used from then on. */
  art?: () => SceneArt;
}
export interface Scene {
  resize(): void;
  /**
   * Draws `view` at wall time `nowMs`. `local` is this device's blob slot, or −1 for a watcher or a shared screen;
   * `names` label the two sides (and, three teams of two, the waiting team third) and `tags`, when given, each blob by
   * slot (teams show them under the blobs).
   * `outcome` supplies closed scores and point effects; null while an online match has no closed snapshot yet.
   * Returns what happened since the last frame, for the app's sounds and haptics.
   */
  draw(
    view: WorldView,
    nowMs: number,
    local: number,
    names?: readonly string[],
    tags?: readonly string[],
    outcome?: WorldView | null,
  ): readonly Cue[];
  destroy(): void;
}

type CounterKey = "hitCounter" | "netCounter" | "floorCounter";
type Counters = Record<CounterKey, number>;
const COUNTED: Partial<Record<Cue["kind"], CounterKey>> = {
  hit: "hitCounter",
  net: "netCounter",
  floor: "floorCounter",
};
const counters = (view: WorldView): Counters => ({
  hitCounter: view.hitCounter,
  netCounter: view.netCounter,
  floorCounter: view.floorCounter,
});
const MAX_RATIO = 3;

/** The scale and offset that fit a `courtW`-wide court inside a `width`×`height` canvas, centred. */
export function letterbox(
  width: number,
  height: number,
  courtW: number = COURT_W,
): { scale: number; x: number; y: number } {
  const scale = Math.max(0, Math.min(width / courtW, height / COURT_H));
  return {
    scale,
    x: (width - courtW * scale) / 2,
    y: (height - COURT_H * scale) / 2,
  };
}

interface Stage {
  canvas: SceneCanvas;
  options: SceneOptions;
  random: () => number;
  art: () => SceneArt;
}

function drawStage(
  g: CanvasRenderingContext2D,
  { canvas, options, random, art }: Stage,
  shake: number,
  view: WorldView,
  nowMs: number,
) {
  const W = view.court.width,
    netX = view.court.net;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = INK;
  g.fillRect(0, 0, canvas.width, canvas.height);
  const fit = letterbox(canvas.width, canvas.height, W);
  const full = options.fullCourt?.() ?? false;
  const jolt = !full && shake > 0.2 ? shake : 0;
  g.setTransform(
    fit.scale,
    0,
    0,
    fit.scale,
    fit.x + (random() - 0.5) * jolt * fit.scale,
    fit.y + (random() - 0.5) * jolt * fit.scale,
  );
  if (full && fit.scale > 0)
    drawCourt(W, art, g, nowMs, fit.x / fit.scale, fit.y / fit.scale, true);
  g.save();
  g.beginPath();
  g.rect(0, 0, W, COURT_H);
  g.clip();
  if (!full) drawCourt(W, art, g, nowMs);
  const onCourt = view.blobs.filter((blob) => !blob.benched);
  for (const blob of onCourt)
    drawShadow(g, blob.x, SAND_Y - blob.y, BODY_RADIUS);
  drawShadow(
    g,
    view.ball.x,
    SAND_Y - (view.ball.y + BALL_RADIUS),
    BALL_RADIUS * 0.8,
  );
  drawNet(netX, g, nowMs);
}

function trackCues(effects: Effects, restart: () => void) {
  let previous: WorldView | undefined;
  let previousOutcome: WorldView | undefined;
  let high: Counters | undefined;
  return function reactions(
    view: WorldView,
    nowMs: number,
    labels: readonly string[],
    outcome: WorldView | null,
  ): Cue[] {
    const W = view.court.width;
    // A new match, or a view from before the last one: start the presentation over.
    if (previous && view.step < previous.step - STEPS_PER_SECOND) {
      previous = undefined;
      previousOutcome = undefined;
      restart();
    }
    // A predicted hit that a rollback took back and then happened for real sounds once: each counter fires only
    // past the furthest it has been shown this match.
    if (!previous || !high) high = counters(view);
    const cues = cuesBetween(previous, view, false).filter((cue) => {
      const key = COUNTED[cue.kind];
      if (!key) return true;
      if (!advanced(high![key], view[key])) return false;
      high![key] = view[key];
      return true;
    });
    previous = view;
    effects.react(cues, view, nowMs, labels, W);
    if (outcome && outcome !== previousOutcome) {
      const outcomeCues = outcomeCuesBetween(previousOutcome, outcome);
      const outcomeLabels =
        outcome.format === "2v2v2"
          ? courtTeams(outcome).map(
              (team) => labels[courtTeams(view).indexOf(team)]!,
            )
          : labels;
      effects.react(outcomeCues, outcome, nowMs, outcomeLabels, W);
      cues.push(...outcomeCues);
    }
    previousOutcome = outcome ?? undefined;
    return cues;
  };
}

export function createScene(
  canvas: SceneCanvas,
  options: SceneOptions = {},
): Scene {
  const g = canvas.getContext("2d");
  const random = options.random ?? Math.random;
  const ratio =
    options.pixelRatio ??
    (() => (typeof devicePixelRatio === "number" ? devicePixelRatio : 1));
  const art: () => SceneArt = options.art ?? (() => ({}));
  const calm = options.reducedMotion === true;
  const jelly = createJelly(random);
  let box = { w: -1, h: -1, r: -1 };
  let lastNow = -1;
  let destroyed = false;
  const stage = { canvas, options, random, art };
  const effects = new Effects(random, jelly, calm);
  let trail: TrailPoint[] = [];

  const resize = () => {
    const r = Math.min(MAX_RATIO, Math.max(1, ratio())),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    box = { w, h, r };
    const width = Math.max(1, Math.round(w * r)),
      height = Math.max(1, Math.round(h * r));
    // Even assigning the same dimension clears the canvas and resets its drawing state.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  };

  const reactions = trackCues(effects, () => {
    effects.banner = undefined;
    jelly.reset();
    trail = [];
  });

  function updateTrail(view: WorldView, nowMs: number) {
    if (view.ball.live || view.phase === "serve") {
      const lastPoint = trail.at(-1);
      if (
        !lastPoint ||
        Math.hypot(lastPoint.x - view.ball.x, lastPoint.y - view.ball.y) > 30
      )
        trail = [];
      trail.push({ x: view.ball.x, y: view.ball.y, at: nowMs });
      if (trail.length > 9) trail.shift();
    }
  }

  return {
    resize,
    draw(view, nowMs, local, given, tags, outcome = view) {
      if (destroyed || !g) return [];
      if (
        box.w !== canvas.clientWidth ||
        box.h !== canvas.clientHeight ||
        box.r !== Math.min(MAX_RATIO, Math.max(1, ratio()))
      )
        resize();
      const dt =
        lastNow < 0 ? 0 : Math.min(0.1, Math.max(0, (nowMs - lastNow) / 1000));
      lastNow = nowMs;
      const labels = teamLabels(view, given);
      const hues = huesOf(view);
      const cues = reactions(view, nowMs, labels, outcome);
      effects.advance(dt);
      updateTrail(view, nowMs);
      const poses = jelly.update(view.blobs, nowMs);
      drawStage(g, stage, effects.shake, view, nowMs);
      drawPlayers(
        g,
        view,
        { art, flashes: effects.flashes, hues },
        { poses, local, nowMs, labels, outcome, tags },
      );
      drawBall(trail, art, effects.ballSquash, g, view.ball, nowMs);
      effects.draw(g);
      drawBallMarker(g, view.ball);
      drawHud(g, { view, labels, now: nowMs, outcome, hues }, effects, calm);
      g.restore();
      return cues;
    },
    destroy() {
      destroyed = true;
      effects.clear();
    },
  };
}

export { sideColor };
export { moodOf } from "./scene-teams.js";
