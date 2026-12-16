import Phaser from "phaser";
import { registerPhaserPlaytestCapture } from "fuse-ui/playtest-renderer";
import type { WorldView } from "../../engine/view.js";
import type { RiderPoses } from "../time/reconcile.js";
import { type ThemeDefinition } from "../themes.js";
import { mapGround, paintMapGround } from "../arena-maps.js";
import { crossViews, quarterTurnView } from "../arena-views.js";
import { observeArenaDisplay } from "./viewport.js";

import { ArenaScene } from "./arena-scene.js";
export interface ArenaOptions {
  renderer?: "auto" | "canvas";
  quality?: "high" | "low";
  resolution?: "display" | "world";
  rotateToFit?: boolean;
  onStatus?: (status: "ready" | "context-lost" | "restored") => void;
  /**
   * How much of the arena's artwork has arrived, from 0 to 1. Called as the loader advances and once more at 1 when
   * it finishes, so a screen can show the wait and tell a slow load from a stuck one.
   */
  onProgress?: (loaded: number) => void;
}
export interface ArenaMetrics {
  renderer: string;
  objects: number;
  particles: number;
  renderMs: number;
  automaticLoopRunning: boolean;
  trailHistoryBuilds: number;
  /** Established trail segments whose path geometry was built, summed over every frame drawn. */
  trailSegmentsBuilt: number;
  /** False when Phaser's texture READY listeners changed shape and the #127 guard could not install. */
  defaultTextureGuard: boolean;
}
export interface PhaserArena {
  ready: Promise<void>;
  render(
    snapshot: WorldView,
    now: number,
    theme: ThemeDefinition,
    matchId: string,
    selfId?: string,
    replay?: boolean,
    riderPoses?: RiderPoses,
  ): void;
  resize(width: number, height: number): void;
  reset(): void;
  destroy(): void;
  metrics(): ArenaMetrics;
}

/**
 * The Phaser release `guardDefaultTextures` was last verified against (#344 checked the READY listeners on Phaser 4).
 * `games/fuse-riders/tests/phaser-version.test.ts` fails when `package.json` or the installed Phaser differs, so a bump re-verifies it.
 */
export const GUARDED_PHASER_VERSION = "4.2.1";

/**
 * A navigation can abort the embedded default images Phaser decodes at boot. Its texture manager still emits READY,
 * and the WebGL renderer then reads `__DEFAULT` and throws (#127). Take over the two READY listeners Phaser
 * registers (renderer boot, then game start) and run them, in that order, only when the default textures exist.
 * A Phaser whose boot does not match is left untouched, and `metrics().defaultTextureGuard` reports it.
 */
function guardDefaultTextures(game: Phaser.Game, failed: () => void): boolean {
  const textures = game.textures;
  const READY = Phaser.Textures.Events.READY;
  const renderer = game.renderer as unknown as { boot?: () => void } | null;
  const internal = game as unknown as { texturesReady?: () => void };
  const listeners = textures.listeners(READY);
  if (
    listeners.length !== 2 ||
    !renderer ||
    listeners[0] !== renderer.boot ||
    listeners[1] !== internal.texturesReady
  )
    return false;
  textures.off(READY);
  textures.once(READY, () => {
    if (
      !["__DEFAULT", "__MISSING", "__WHITE"].every((key) =>
        textures.exists(key),
      )
    ) {
      // This game never starts, and game.destroy() only completes on a step it will never take: release the window
      // resize/orientation listeners its ScaleManager added at boot so the game and its GL context can be collected.
      game.scale.stopListeners();
      failed();
      return;
    }
    renderer.boot!.call(renderer);
    internal.texturesReady!.call(game);
  });
  return true;
}

function startGame(
  canvas: HTMLCanvasElement,
  scene: ArenaScene,
  options: ArenaOptions,
) {
  const context =
    options.renderer === "canvas"
      ? null
      : canvas.getContext("webgl", { alpha: false, antialias: true });
  return new Phaser.Game({
    type: context ? Phaser.WEBGL : Phaser.CANVAS,
    canvas,
    width: canvas.width,
    height: canvas.height,
    backgroundColor: "#020715",
    banner: false,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    render: {
      antialias: true,
      antialiasGL: true,
      pixelArt: false,
      roundPixels: false,
      powerPreference: "high-performance",
    },
    fps: { target: 60, smoothStep: false },
    scene,
  });
}

function observeContext(
  canvas: HTMLCanvasElement,
  scene: ArenaScene,
  options: ArenaOptions,
) {
  let lost = false;
  const onLost = (event: Event) => {
    event.preventDefault();
    lost = true;
    scene.resetEffects();
    options.onStatus?.("context-lost");
  };
  const onRestored = () => {
    lost = false;
    scene.invalidate();
    scene.resetEffects();
    options.onStatus?.("restored");
  };
  const onLeaving = () => scene.cancelPreload();
  window.addEventListener("beforeunload", onLeaving);
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  return {
    lost: () => lost,
    dispose() {
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      window.removeEventListener("beforeunload", onLeaving);
    },
  };
}

interface Backing {
  width: number;
  height: number;
  rotated: boolean;
}
function fitCameras(
  scene: ArenaScene,
  backing: Backing,
  {
    width,
    height,
    crossed,
  }: { width: number; height: number; crossed: boolean },
) {
  const screenWidth = backing.rotated ? backing.height : backing.width;
  const screenHeight = backing.rotated ? backing.width : backing.height;
  const zoomX = screenWidth / width,
    zoomY = screenHeight / height;
  const views = crossed
    ? crossViews(width, height, screenWidth, screenHeight)
    : [
        {
          x: 0,
          y: 0,
          width: screenWidth,
          height: screenHeight,
          scrollX: 0,
          scrollY: 0,
        },
      ];
  const cameras = scene.cameras;
  while (cameras.cameras.length > views.length)
    cameras.remove(cameras.cameras[cameras.cameras.length - 1]!);
  while (cameras.cameras.length < views.length) cameras.add(0, 0, 1, 1);
  for (const [index, original] of views.entries()) {
    const view = backing.rotated
      ? quarterTurnView(original, screenHeight, zoomY)
      : original;
    cameras.cameras[index]!.setViewport(view.x, view.y, view.width, view.height)
      .setOrigin(0, 0)
      .setScroll(view.scrollX, view.scrollY)
      .setZoom(zoomX, zoomY)
      .setRotation(backing.rotated ? Math.PI / 2 : 0);
  }
}

function paintApronTile(
  canvas: HTMLCanvasElement,
  snapshot: WorldView,
  theme: ThemeDefinition,
) {
  const ground = mapGround(snapshot.map, theme);
  const tile = canvas.ownerDocument.createElement("canvas");
  tile.width = tile.height = 192;
  const ctx = tile.getContext("2d");
  if (ctx) {
    ctx.fillStyle = ground.floorEdge;
    ctx.fillRect(0, 0, tile.width, tile.height);
    paintMapGround(ctx, snapshot.map, tile.width, tile.height);
    ctx.strokeStyle = ground.grid;
    const step =
      tile.width / Math.max(1, Math.round(tile.width / ground.gridSize));
    ctx.beginPath();
    for (let line = 0; line < tile.width; line += step) {
      ctx.moveTo(line + 0.5, 0);
      ctx.lineTo(line + 0.5, tile.height);
      ctx.moveTo(0, line + 0.5);
      ctx.lineTo(tile.width, line + 0.5);
    }
    ctx.stroke();
    ctx.fillStyle = "rgba(3, 9, 25, 0.38)";
    ctx.fillRect(0, 0, tile.width, tile.height);
    canvas.style.setProperty("--arena-apron", `url("${tile.toDataURL()}")`);
  }
}

function mobileApron(canvas: HTMLCanvasElement) {
  let apronKey = "";
  return (snapshot: WorldView, theme: ThemeDefinition) => {
    if (!canvas.closest(".mobile-play")) return;
    const key = `${snapshot.map}:${theme.id}`;
    if (key === apronKey) return;
    apronKey = key;
    paintApronTile(canvas, snapshot, theme);
  };
}

function createViewport(
  game: Phaser.Game,
  scene: ArenaScene,
  {
    canvas,
    display,
    options,
  }: {
    canvas: HTMLCanvasElement;
    display: ReturnType<typeof observeArenaDisplay>;
    options: ArenaOptions;
  },
) {
  return function fit(width: number, height: number, crossed: boolean) {
    const backing =
      options.resolution === "world"
        ? { width, height, rotated: false }
        : display.backing(width, height);
    if (
      game.scale.width !== backing.width ||
      game.scale.height !== backing.height
    )
      game.scale.resize(backing.width, backing.height);
    // CSS layout remains independent of the physical canvas; all drawing stays in world units.
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    // The crossed map is the same world seen through four cameras, each showing one quarter in the opposite corner
    // of the screen. Nothing that is drawn knows: every object is clipped at a seam and picked up past it for free.
    scene.rotated = backing.rotated;
    // The smokes read this; writing it every frame mutates the DOM 60 times a second for nothing.
    const orientation = backing.rotated ? "portrait" : "landscape";
    if (canvas.dataset.arenaOrientation !== orientation)
      canvas.dataset.arenaOrientation = orientation;
    fitCameras(scene, backing, { width, height, crossed });
  };
}

/** One external presentation clock; Phaser physics and input are deliberately disabled. */
export function createPhaserArena(
  canvas: HTMLCanvasElement,
  options: ArenaOptions = {},
): PhaserArena {
  let resolveReady!: () => void;
  let rejectReady!: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  let destroyed = false;
  let booted = false;
  let lastNow = 0;
  let renderMs = 0;
  const drawApron = mobileApron(canvas);
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  const display = observeArenaDisplay(canvas, options.rotateToFit);
  const scene = new ArenaScene(
    options.quality === "low" ? 160 : 480,
    () => {
      if (destroyed) return;
      game.loop.stop();
      booted = true;
      // The loader stops short of 1 when the last file completes the queue; a screen showing a bar needs the end.
      options.onProgress?.(1);
      options.onStatus?.("ready");
      resolveReady();
    },
    (loaded) => {
      if (!destroyed && !booted) options.onProgress?.(loaded);
    },
  );
  const game = startGame(canvas, scene, options);
  const defaultTextureGuard = guardDefaultTextures(game, () => {
    if (!destroyed) rejectReady(new Error("Default textures did not load"));
  });
  const context = observeContext(canvas, scene, options);
  const stopCapture = registerPhaserPlaytestCapture(canvas.ownerDocument, game);
  const fit = createViewport(game, scene, { canvas, display, options });
  const resize = (width: number, height: number, crossed = false) => {
    if (destroyed || !booted) return;
    fit(width, height, crossed);
  };
  return {
    ready,
    render(snapshot, now, theme, matchId, selfId, replay, riderPoses) {
      if (!booted || destroyed || context.lost() || document.hidden) return;
      const start = performance.now();
      resize(snapshot.width, snapshot.height, snapshot.map === "cross");
      drawApron(snapshot, theme);
      scene.paint({
        s: snapshot,
        now,
        theme,
        matchId,
        selfId,
        replay,
        riderPoses,
      });
      game.step(
        now,
        lastNow ? Math.min(50, Math.max(0, now - lastNow)) : 16.667,
      );
      lastNow = now;
      renderMs = performance.now() - start;
    },
    resize,
    reset() {
      scene.resetEffects();
      lastNow = 0;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopCapture();
      display.destroy();
      context.dispose();
      scene.cancelPreload();
      if (!booted) rejectReady(new Error("Renderer disposed before loading"));
      game.destroy(false); // caller owns the DOM node
      if (game.scene.isBooted) game.step(0, 0); // SceneManager needs its system scene; otherwise the first normal frame flushes destruction.
    },
    metrics: () => ({
      renderer: game.renderer?.type === Phaser.WEBGL ? "webgl" : "canvas",
      objects: scene.objectCount(),
      particles: scene.particleCount(),
      renderMs,
      automaticLoopRunning: game.loop.running,
      trailHistoryBuilds: scene.trailHistoryBuilds,
      trailSegmentsBuilt: scene.trailSegmentsBuilt,
      defaultTextureGuard,
    }),
  };
}
