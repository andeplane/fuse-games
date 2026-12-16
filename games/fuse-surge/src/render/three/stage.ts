import * as THREE from "three";
import { registerPlaytestCapture } from "fuse-ui/playtest-input";
import { createCueWatch } from "../cues.js";
import { createHud, type HudSkin } from "../hud.js";
import type { Theme } from "../looks.js";
import type { Scene, SceneCanvas, SceneOptions } from "../scene.js";
import { release } from "./kit.js";
import { createCamera } from "./stage-camera.js";
import { createPipeline } from "./stage-pipeline.js";
import { createStageWorld } from "./stage-world.js";

/**
 * A match drawn in 3D: the look's set, a figure for every rider, a model for every surge, sparks, and the flat
 * layer of names and scores over it. Like the 2D picture it runs no loop, timer or physics of its own: the app calls
 * `draw` with the view to show and the wall clock, and nothing here feeds back into the match.
 */
export interface Stage3d extends Scene {
  /** Rebuilds the world in another look, keeping the canvas and its GPU context. */
  setTheme(theme: Theme): void;
}
export interface StageOptions extends SceneOptions {
  /** Without the board the picture fills the canvas and shows no scores (the menu's demo). */
  board?: boolean;
  /** The GPU took the canvas's context away (a backgrounded phone, a driver reset): nothing more can be drawn on it. */
  onContextLost?: () => void;
}
/** The canvas the world is drawn on: a real one, since WebGL needs it. */
export type GlCanvas = HTMLCanvasElement;

const MAX_RATIO = 2;

export const skinOf = (theme: Theme): HudSkin => ({
  low: theme.low.color,
  high: theme.high.color,
  tall: theme.tall,
  flip: theme.flip,
  accent: theme.deck.trim,
});

const MAX_FRAME_MS = 100;
function frameDuration({ nowMs, lastNow }: { nowMs: number; lastNow: number }) {
  return lastNow < 0 ? 0 : Math.min(MAX_FRAME_MS, Math.max(0, nowMs - lastNow));
}
export function createStage3d(
  canvas: GlCanvas,
  overlay: SceneCanvas,
  initial: Theme,
  options: StageOptions = {},
): Stage3d {
  const doc = canvas.ownerDocument;
  const random = options.random ?? Math.random;
  const ratio =
    options.pixelRatio ??
    (() => (typeof devicePixelRatio === "number" ? devicePixelRatio : 1));
  const calm = options.reducedMotion === true;

  const pipeline = createPipeline(canvas);
  const { camera, fitCamera, bump, aimCamera } = createCamera(
    options.board !== false,
    { random, calm },
  );
  const hud = createHud(overlay, skinOf(initial), {
    pixelRatio: ratio,
    reducedMotion: calm,
    board: options.board !== false,
  });
  let theme = initial;
  let scene = new THREE.Scene();
  const world = createStageWorld(doc, random, bump);
  let box_ = { w: -1, h: -1, r: -1 };

  const build = () => {
    scene = new THREE.Scene();
    world.build(scene, theme);
    pipeline.configure(scene, camera, theme);
    hud.setSkin(skinOf(theme));
    box_ = { w: -1, h: -1, r: -1 };
  };
  const demolish = () => {
    release(scene);
    scene.clear();
  };

  const resize = () => {
    const r = Math.min(MAX_RATIO, Math.max(1, ratio())),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    hud.resize();
    if (box_.w === w && box_.h === h && box_.r === r) return;
    if (w < 1 || h < 1) return;
    box_ = { w, h, r };

    pipeline.resize(box_);
    fitCamera(box_);
  };
  const watch = createCueWatch();
  let lastNow = -1,
    destroyed = false;

  const draw: Scene["draw"] = (view, nowMs, local, names = []) => {
    if (destroyed) return [];
    resize();
    const frame = { nowMs, dtMs: frameDuration({ nowMs, lastNow }), local };
    lastNow = nowMs;
    const cues = watch(view);
    hud.react(cues, view, nowMs, names);

    world.animate(view, cues, frame);
    aimCamera(frame);
    pipeline.render(scene, camera);
    world.project(view, camera);
    hud.draw(view, nowMs, local, names, world.tags, world.hints);
    return cues;
  };

  // A context taken away cannot be drawn on again here: say so, and whoever owns the picture shows another.
  const lost = (event: Event) => {
    if (destroyed) return;
    event.preventDefault();
    options.onContextLost?.();
  };
  canvas.addEventListener("webglcontextlost", lost);
  const shutDown = () => {
    canvas.removeEventListener("webglcontextlost", lost);
    demolish();
    pipeline.dispose();
  };
  try {
    build();
  } catch (error) {
    // A look that cannot be built must not leave a context behind: the 2D look takes over.
    destroyed = true;
    shutDown();
    throw error;
  }
  const stopPlaytestCapture = registerPlaytestCapture(doc, async () => {
    if (destroyed || !canvas.isConnected || pipeline.contextLost())
      return new Map();
    return pipeline.capture(scene, camera);
  });
  return {
    resize,
    draw,
    setTheme(next) {
      demolish();
      theme = next;
      build();
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopPlaytestCapture();
      shutDown();
    },
  };
}
