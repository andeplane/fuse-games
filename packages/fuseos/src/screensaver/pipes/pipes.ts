/**
 * 3D Pipes in three.js: the Windows 98 screen saver as remade by Isaiah Odhner (https://github.com/1j01/pipes, MIT).
 * This module and `three` are a lazy chunk: nothing imports it statically, the screen saver overlay
 * `await import()`s it the moment the saver starts (tests/fuseos-screensaver-lazy.test.ts pins that).
 *
 * The rules live in `pipesModel.ts`; this file only builds meshes, points the camera and paints the dissolve.
 * The WebGL renderer is injected so the scene graph can be exercised without a GPU.
 */
import {
  AmbientLight,
  CanvasTexture,
  DirectionalLight,
  PerspectiveCamera,
  RepeatWrapping,
  Scene,
  Texture,
  WebGLRenderer,
} from "three";
import { Pipe } from "./pipeMesh";
import type { JointStyle, Random } from "./pipesModel";
import {
  cameraPosition,
  chance,
  dissolveBlocksPerFrame,
  dissolveGrid,
  dissolveOrder,
  jointChances,
  PipeGrid,
  pipeCount,
  resolveJointStyle,
  sceneLifetimeMs,
} from "./pipesModel";

export type PipesOptions = {
  joints: JointStyle;
  /** The Utah teapot turns up at a joint now and then (one in two hundred turns; one in twenty on a candy cane scene). */
  teapots: boolean;
  /** Two or three pipes per scene instead of one. */
  multiple: boolean;
};

/** The part of three's WebGLRenderer the saver uses; a fake stands in for it in tests. */
export type PipesRenderer = {
  setSize(width: number, height: number): void;
  render(scene: Scene, camera: PerspectiveCamera): void;
  clear(): void;
  dispose(): void;
};

export type PipesDeps = {
  createRenderer: (canvas: HTMLCanvasElement) => PipesRenderer;
  requestFrame: (callback: (time: number) => void) => number;
  cancelFrame: (handle: number) => void;
  setTimeout: (
    callback: () => void,
    ms: number,
  ) => ReturnType<typeof setTimeout>;
  clearTimeout: (handle: ReturnType<typeof setTimeout>) => void;
  /** Calls back when the host resizes; returns an unsubscribe. */
  subscribeResize: (onResize: () => void) => () => void;
  random: Random;
};

export const defaultPipesDeps: PipesDeps = {
  createRenderer: (canvas) =>
    new WebGLRenderer({ alpha: true, antialias: true, canvas }),
  requestFrame: (callback) => window.requestAnimationFrame(callback),
  cancelFrame: (handle) => window.cancelAnimationFrame(handle),
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle),
  subscribeResize: (onResize) => {
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  },
  random: () => Math.random(),
};

/** What a test or the overlay can read back; counts only, never three objects. */
export type PipesStats = {
  /** Scenes started so far (the first counts). */
  scenes: number;
  /** Pipes in the current scene. */
  pipes: number;
  /** Meshes in the current scene: segments plus joints. */
  meshes: number;
  /** Teapots in the current scene. */
  teapots: number;
  /** The dissolve is painting over the scene. */
  dissolving: boolean;
  /** The joint style of the current scene ("cycle" resolved); undefined before the first scene. */
  style: Exclude<JointStyle, "cycle"> | undefined;
};

export type PipesHandle = {
  stop(): void;
  stats(): PipesStats;
};

const DISSOLVE_SECONDS = 2;
const CANDY_CANE_CHANCE = 1 / 20;
const CANDY_CANE_TEAPOT_CHANCE = 1 / 20;
/** Pick each scene’s joint style and reuse the striped texture for the lifetime of this saver. */
function pipeAppearance(options: PipesOptions, rng: Random) {
  let cycleIndex = 0;
  let currentStyle: Exclude<JointStyle, "cycle"> | undefined;
  let candyCane: Texture | undefined;
  let candyCaneTried = false;
  const next = () => {
    const style = resolveJointStyle(options.joints, cycleIndex);
    currentStyle = style;
    if (options.joints === "cycle") cycleIndex += 1;
    let chances = jointChances(style, options.teapots);
    let texture: Texture | undefined;
    if (chance(rng, CANDY_CANE_CHANCE)) {
      if (!candyCaneTried) {
        candyCaneTried = true;
        candyCane = createCandyCaneTexture();
      }
      texture = candyCane;
      if (options.teapots)
        chances = { ...chances, teapot: CANDY_CANE_TEAPOT_CHANCE };
    }
    return { chances, texture };
  };
  return {
    next,
    style: () => currentStyle,
    dispose: () => candyCane?.dispose(),
  };
}
function createViewport(container: HTMLElement, deps: PipesDeps) {
  const webgl = document.createElement("canvas");
  const overlay = document.createElement("canvas");
  for (const canvas of [webgl, overlay]) {
    canvas.style.position = "absolute";
    canvas.style.inset = "0";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    container.appendChild(canvas);
  }
  overlay.setAttribute("data-testid", "pipes-dissolve");
  webgl.setAttribute("data-testid", "pipes-webgl");
  const ctx2d = overlay.getContext("2d");

  const renderer = deps.createRenderer(webgl);
  const camera = new PerspectiveCamera(45, 1, 1, 100000);
  const scene = new Scene();
  scene.add(new AmbientLight(0x111111));
  const light = new DirectionalLight(0xffffff, 0.9);
  light.position.set(-1.2, 1.5, 0.5);
  scene.add(light);

  return { webgl, overlay, ctx2d, renderer, camera, scene };
}
function viewportChanged(
  container: HTMLElement,
  width: number,
  height: number,
) {
  return (
    width !== Math.max(1, container.clientWidth || window.innerWidth) ||
    height !== Math.max(1, container.clientHeight || window.innerHeight)
  );
}
/**
 * Starts the saver inside `container`, which gets two canvases: WebGL for the pipes and a 2D one on top for the
 * dissolve. Draws until `stop()`; the container is emptied again then.
 */
export function startPipes(
  container: HTMLElement,
  options: PipesOptions,
  deps: PipesDeps = defaultPipesDeps,
): PipesHandle {
  const rng = deps.random;
  const { webgl, overlay, ctx2d, renderer, camera, scene } = createViewport(
    container,
    deps,
  );
  const grid = new PipeGrid();
  let pipes: Pipe[] = [];
  let scenes = 0;
  const appearance = pipeAppearance(options, rng);

  let width = 0;
  let height = 0;
  const resize = () => {
    width = Math.max(1, container.clientWidth || window.innerWidth);
    height = Math.max(1, container.clientHeight || window.innerHeight);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    overlay.width = width;
    overlay.height = height;
    dissolve?.repaint();
  };

  let dissolve: Dissolve | undefined;
  let clearTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleClear = () => {
    clearTimer = deps.setTimeout(clear, sceneLifetimeMs(rng));
  };
  const clear = () => {
    scheduleClear();
    if (dissolve) return;
    const { columns, rows } = dissolveGrid(width, height);
    dissolve = new Dissolve(
      ctx2d,
      dissolveOrder(rng, columns, rows),
      columns,
      rows,
      dissolveBlocksPerFrame(columns * rows, DISSOLVE_SECONDS),
      () => {
        reset();
        dissolve = undefined;
      },
    );
  };
  const reset = () => {
    renderer.clear();
    for (const pipe of pipes) {
      scene.remove(pipe.object3d);
      pipe.dispose();
    }
    pipes = [];
    grid.clear();
    look();
  };
  const look = () => {
    const [x, y, z] = cameraPosition(rng);
    camera.position.set(x, y, z);
    camera.lookAt(0, 0, 0);
  };

  const spawn = () => {
    scenes += 1;
    const { chances, texture } = appearance.next();
    const count = pipeCount(rng, options.multiple);
    for (let index = 0; index < count; index += 1)
      pipes.push(new Pipe(scene, grid, rng, chances, texture));
  };

  let frame: number | undefined;
  const animate = () => {
    if (viewportChanged(container, width, height)) resize();
    for (const pipe of pipes) pipe.update();
    if (pipes.length === 0) spawn();
    if (!dissolve) renderer.render(scene, camera);
    dissolve?.advance();
    frame = deps.requestFrame(animate);
  };

  resize();
  look();
  const unsubscribeResize = deps.subscribeResize(resize);
  scheduleClear();
  frame = deps.requestFrame(animate);

  return {
    stop: () => {
      if (frame !== undefined) deps.cancelFrame(frame);
      frame = undefined;
      if (clearTimer !== undefined) deps.clearTimeout(clearTimer);
      clearTimer = undefined;
      unsubscribeResize();
      for (const pipe of pipes) pipe.dispose();
      pipes = [];
      appearance.dispose();
      renderer.dispose();
      webgl.remove();
      overlay.remove();
    },
    stats: () => ({
      scenes,
      pipes: pipes.length,
      meshes: pipes.reduce((sum, pipe) => sum + pipe.meshes, 0),
      teapots: pipes.reduce((sum, pipe) => sum + pipe.teapots, 0),
      dissolving: dissolve !== undefined,
      style: appearance.style(),
    }),
  };
}
/** Paints random blocks black over the frozen last frame until nothing is left, then calls back. */
class Dissolve {
  private index = 0;

  constructor(
    private readonly ctx: CanvasRenderingContext2D | null,
    private readonly order: readonly { column: number; row: number }[],
    private readonly columns: number,
    private readonly rows: number,
    private readonly perFrame: number,
    private readonly onDone: () => void,
  ) {}

  advance(): void {
    const until = Math.min(this.order.length, this.index + this.perFrame);
    for (; this.index < until; this.index += 1) this.paint(this.index);
    if (this.index >= this.order.length) this.finish();
  }

  /** After a resize the overlay canvas is blank again; paint what was already dissolved. */
  repaint(): void {
    for (let index = 0; index < this.index; index += 1) this.paint(index);
  }

  private paint(index: number): void {
    const cell = this.order[index];
    if (!cell || !this.ctx) return;
    const width = this.ctx.canvas.width / this.columns;
    const height = this.ctx.canvas.height / this.rows;
    this.ctx.fillStyle = "black";
    this.ctx.fillRect(
      Math.floor(cell.column * width),
      Math.floor(cell.row * height),
      Math.ceil(width),
      Math.ceil(height),
    );
  }

  private finish(): void {
    this.ctx?.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height);
    this.onDone();
  }
}

/** Upstream ships a candy cane PNG; this draws the same diagonal red and white stripes. Undefined without a 2D canvas. */
export function createCandyCaneTexture(size = 64): Texture | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = "#d4001a";
  const stripe = size / 4;
  for (let offset = -size; offset < size * 2; offset += stripe * 2) {
    ctx.beginPath();
    ctx.moveTo(offset, 0);
    ctx.lineTo(offset + stripe, 0);
    ctx.lineTo(offset + stripe - size, size);
    ctx.lineTo(offset - size, size);
    ctx.closePath();
    ctx.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(2, 2);
  return texture;
}
