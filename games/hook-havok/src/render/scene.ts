import Phaser from "phaser";
import { registerPhaserPlaytestCapture } from "fuse-ui/playtest-renderer";
import type { WorldView } from "../engine/view.js";
import { Feedback, type Cue } from "./feedback.js";

import { Belfry } from "./belfry.js";
import {
  canvasToWorld,
  wholeArena,
  VIEW_WIDTH,
  VIEW_HEIGHT,
} from "./camera.js";
export interface ShowcaseHandle {
  drawFrame(now: number): void;
  resetFeedback(): void;
  destroy(): void;
  setPaused(value: boolean): void;
  /** Stop or resume drawing altogether, for a scene nobody can see. An externally stepped scene has no loop to stop. */
  setAwake(value: boolean): void;
  replay(): void;
  setIdle(value: boolean): void;
  setAtmosphere(value: boolean): void;
  seek(time: number): void;
  /** Local display option: frame the living keepers instead of the whole arena. */
  setFollow(value: boolean): void;
  resizeViewport(): void;
  /** A canvas point, as fractions (0–1) of its box, in world units under the current camera. */
  toWorld(u: number, v: number): { x: number; y: number };
}
interface Options {
  externallyStepped?: boolean;
  phoneViewport?: boolean;
  keyboardAim?(): { x: number; y: number } | undefined;
  /** Where the local keeper's bomb would be aimed on release (arc preview only). */
  bombAim?(): { x: number; y: number } | undefined;
  cue?(cue: Cue): void;
  view?(): WorldView;
  debug?(): boolean;
  paused: boolean;
  idleOnly: boolean;
  atmosphere: boolean;
  ready(): void;
  failed(message: string): void;
  phase(label: string): void;
  time(ms: number): void;
}

/**
 * Backing pixels per world unit: the display density up to 2×, so TVs and
 * high-density laptops draw sharp ink instead of a stretched 1600×900 canvas.
 * `?res=1` (or 1.5, 2) pins it for comparisons.
 */
export function renderScale(): number {
  const pinned = Number(new URLSearchParams(location.search).get("res"));
  if (pinned >= 1 && pinned <= 2) return pinned;
  const pixels = (devicePixelRatio || 1) * Math.min(screen.width || 1600, 3840);
  return Math.min(2, Math.max(1, Math.round((pixels / 1600) * 4) / 4));
}

function createPlayback(host: HTMLElement, options: Options) {
  const feedback = new Feedback();
  const res = renderScale();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  /** Diagnostic lists for the browser checks, written only when they change. */
  const written = new Map<string, string>();
  const writeList = (key: string, list: readonly unknown[]) => {
    const last = written.get(key);
    if (!list.length && last === "[]") return;
    const text = list.length ? JSON.stringify(list) : "[]";
    if (text === last) return;
    written.set(key, text);
    host.dataset[key] = text;
  };

  const view = wholeArena({ width: 1600, height: 900 });
  const state = {
    host,
    options,
    feedback,
    res,
    reduced,
    writeList,
    resizeViewport,
    paused: options.paused,
    idleOnly: options.idleOnly,
    atmosphere: options.atmosphere,
    follow: false,
    view,
    viewAt: -1,
    viewport: { width: VIEW_WIDTH, height: VIEW_HEIGHT },
    renderedZoom: view.zoom,
    elapsed: 800,
    destroyed: false,
    awake: true,
    built: false,
  };
  function resizeViewport(game: Phaser.Game): void {
    if (state.destroyed || !game.isBooted) return;
    const playing =
      options.phoneViewport &&
      host.ownerDocument.documentElement.hasAttribute("data-fui-play");
    const width =
      playing && host.clientHeight
        ? Math.round((VIEW_HEIGHT * host.clientWidth) / host.clientHeight)
        : VIEW_WIDTH;
    if (!width || width === state.viewport.width) return;
    state.viewport = { width, height: VIEW_HEIGHT };
    game.scale.setGameSize(width * res, VIEW_HEIGHT * res);
  }

  return state;
}
export type Playback = ReturnType<typeof createPlayback>;
/** Phaser owns the only presentation loop. No physics plugin or simulation clock. */
export function createShowcase(
  host: HTMLElement,
  options: Options,
): ShowcaseHandle {
  const state = createPlayback(host, options);
  const { res, resizeViewport } = state;
  const scene = new Belfry(state);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: host,
    width: 1600 * res,
    height: 900 * res,
    transparent: false,
    backgroundColor: "#222941",
    banner: false,
    scene,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    render: { antialias: true, pixelArt: false, roundPixels: false },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  });
  const resize = new ResizeObserver(() => resizeViewport(game));
  if (options.phoneViewport) resize.observe(host);
  const lost = (event: Event) => {
    event.preventDefault();
    options.failed("The graphics context was lost.");
  };
  game.canvas.addEventListener("webglcontextlost", lost);
  const stopCapture = registerPhaserPlaytestCapture(host.ownerDocument, game);
  let previousFrame = 0;
  return {
    drawFrame(now) {
      if (!options.externallyStepped || state.destroyed) return;
      game.step(now, previousFrame ? Math.min(100, now - previousFrame) : 0);
      previousFrame = now;
    },
    resetFeedback() {
      state.feedback.reset();
      scene.resetPeerFeedback();
    },
    setPaused(value) {
      state.paused = value;
    },
    setAwake(value) {
      if (state.awake === value || state.destroyed || options.externallyStepped)
        return;
      state.awake = value;
      // Before the scene is built the loop is what builds it: `create` applies the choice once it has.
      if (!state.built) return;
      if (value) game.loop.wake();
      else game.loop.sleep();
    },
    replay() {
      state.elapsed = 0;
    },
    setIdle(value) {
      state.idleOnly = value;
      state.elapsed = 800;
    },
    setAtmosphere(value) {
      state.atmosphere = value;
    },
    seek(time) {
      if (Number.isFinite(time))
        state.elapsed = Math.max(0, Math.min(11999, time));
    },
    setFollow(value) {
      state.follow = value;
    },
    resizeViewport() {
      resizeViewport(game);
    },
    toWorld(u, v) {
      return canvasToWorld(
        { ...state.view, zoom: state.renderedZoom },
        u,
        v,
        state.viewport,
      );
    },
    destroy() {
      if (state.destroyed) return;
      state.destroyed = true;
      stopCapture();
      resize.disconnect();
      game.canvas.removeEventListener("webglcontextlost", lost);
      scene.teardown();
      game.destroy(true);
      if (game.scene.isBooted) game.step(0, 0);
      host.replaceChildren();
    },
  };
}
