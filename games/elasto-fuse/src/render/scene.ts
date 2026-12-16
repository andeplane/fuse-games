import type { RiderView, WorldView } from "../engine/view.js";
import { LEVELS, WHEEL_RADIUS, inAir, type Level } from "../engine/view-kit.js";
import type { BikeSprites } from "./bike.js";
import { cueGate, cuesBetween, type Cue } from "./cues.js";
import { createEffects, type Effects } from "./effects.js";
import { GOLD, PINK, WHITE, slotColor } from "./palette.js";
import type { CanvasFactory, TerrainArt } from "./terrain.js";
import { ScenePainter } from "./scene-painter.js";

/**
 * Draws one frame of an Elasto Fuse race on a 2D canvas: one pane per followed rider (this device's own, or every
 * rider on a shared screen), each with its camera, the level's ground and sky, the objects as that rider has them,
 * every bike (the pane's own solid, the others as ghosts), the sparks and the words on top.
 *
 * It keeps no loop, timer or physics of its own: the app calls `draw` from its frame callback with the view to show
 * and the wall clock, and everything cosmetic here (cameras, particles, the flower's pulse) moves only as far as that
 * clock says. Nothing here feeds back into the race. The generated art is optional: anything missing is drawn
 * procedurally, so tests and a failed download still show a playable race.
 */
export interface SceneArt extends TerrainArt {
  apple?: CanvasImageSource;
  flower?: CanvasImageSource;
  killer?: CanvasImageSource;
  /** The bike and rider sprites in a slot's colour, when they are ready. */
  bike?(slot: number): BikeSprites | undefined;
}
export interface SceneCanvas {
  width: number;
  height: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
  getContext(kind: "2d"): CanvasRenderingContext2D | null;
}
export interface SceneOptions {
  /** Device pixels per CSS pixel; the window's unless given. */
  pixelRatio?: () => number;
  /** Where the effects' scatter comes from; `Math.random` unless given. */
  random?: () => number;
  /** Fewer sparks and no dust. */
  reducedMotion?: boolean;
  /** The art loaded so far; asked every frame, so images that arrive late are used from then on. */
  art?: () => SceneArt;
  /** Makes the canvas the ground's tile is drawn on; without it the ground is a flat colour. */
  createCanvas?: CanvasFactory;
  /** False for a ride nobody is timing (a menu's background): no clock, apples or banner over it. */
  hud?: boolean;
}
/** What one frame shows beside the race itself. */
export interface Shot {
  /** The rider slots to follow, one pane each (1 to 5). */
  follow: readonly number[];
  /** This device's rider slot, or −1: its engine is the one heard. */
  local: number;
  /** Each rider's name by slot: ghosts' tags and, with several panes, each pane's label. */
  names?: readonly string[];
  /** A line at the bottom: the level's name and the race's number. */
  title?: string;
  /**
   * CSS pixels of the canvas that touch buttons float over (a phone on its side): the clusters in its bottom
   * corners, `left` and `right` wide and `bottom` high. The bike rides in the gap between them.
   */
  covered?: { left: number; right: number; bottom: number };
}
export interface Drawn {
  /** What happened since the last frame, for the app's sounds and haptics. */
  cues: readonly Cue[];
  /** The local rider's engine, for the hum: how fast the driven wheel turns (0 to 1) and whether the gas is held. */
  rev: number;
  gas: boolean;
}
export interface Scene {
  resize(): void;
  draw(view: WorldView, nowMs: number, shot: Shot): Drawn;
  destroy(): void;
}

const MAX_RATIO = 3;
/** The wheel spin, radians a second, that counts as flat out. */
const TOP_SPIN = 45;
/** Which way is down for a rider's `gravity`: 0 up, 1 down, 2 left, 3 right. */
const DOWN: readonly (readonly [number, number])[] = [
  [0, 1],
  [0, -1],
  [-1, 0],
  [1, 0],
];
class Particles {
  private dustOwed = 0;
  constructor(
    private readonly effects: Effects,
    private readonly options: SceneOptions,
  ) {}

  react(cues: readonly Cue[], view: WorldView) {
    const { effects, options } = this;
    const few = options.reducedMotion ? 0.4 : 1;
    for (const cue of cues) {
      if (cue.kind === "apple")
        effects.burst(cue.x, cue.y, GOLD, Math.round(16 * few), 5, {
          life: 0.5,
          size: 0.09,
          fall: 5,
          tag: cue.slot,
        });
      else if (cue.kind === "crash") {
        const color = slotColor(cue.slot);
        effects.burst(cue.x, cue.y, color, Math.round(26 * few), 7, {
          life: 0.8,
          up: 2,
        });
        effects.burst(cue.x, cue.y, WHITE, Math.round(10 * few), 4, {
          life: 0.4,
          size: 0.06,
        });
      } else if (cue.kind === "finish")
        for (const color of [GOLD, PINK, slotColor(cue.slot)])
          effects.burst(cue.x, cue.y, color, Math.round(18 * few), 8, {
            life: 1.1,
            fall: 3,
            up: 3,
            tag: view.riders.length > 1 ? cue.slot : -1,
          });
    }
  }

  /** Dust behind the driven wheel while the gas is held and the wheel is on the ground. */
  dust(map: Level, rider: RiderView, slot: number, dt: number) {
    const { effects, options } = this;
    if (options.reducedMotion || rider.status !== "riding" || !rider.gas)
      return;
    const rear = rider.bike.flipped ? rider.bike.right : rider.bike.left;
    const [gx, gy] = DOWN[rider.gravity] ?? DOWN[1]!;
    const probe = WHEEL_RADIUS + 0.12;
    if (inAir(map, rear.x + gx * probe, rear.y + gy * probe)) return;
    this.dustOwed += dt * 45;
    const back = rider.bike.flipped ? 1 : -1,
      cos = Math.cos(rider.bike.rot),
      sin = Math.sin(rider.bike.rot);
    for (; this.dustOwed >= 1; this.dustOwed--)
      effects.dust(
        rear.x + gx * WHEEL_RADIUS * 0.9,
        rear.y + gy * WHEEL_RADIUS * 0.9,
        cos * back - gx * 0.4,
        sin * back - gy * 0.4,
        "#8ea0d8",
        slot,
      );
  }

  step(view: WorldView, map: Level, shot: Shot, dt: number) {
    if (view.phase === "racing")
      for (const slot of shot.follow) {
        const rider = view.riders[slot];
        if (rider) this.dust(map, rider, slot, dt / 1000);
      }
    this.effects.step(dt / 1000);
  }
}

function wheelSpin(
  mine: RiderView | undefined,
  was: RiderView | undefined,
  dt: number,
) {
  let spin = 0;
  if (mine && was && dt > 0 && mine.status === "riding") {
    const now = mine.bike.flipped ? mine.bike.right : mine.bike.left,
      then = mine.bike.flipped ? was.bike.right : was.bike.left;
    const turned = Math.abs(now.rot - then.rot);
    // A wrapped angle or a restart is not a spin.
    if (turned < Math.PI) spin = Math.min(1, ((turned / dt) * 1000) / TOP_SPIN);
  }
  return spin;
}

function canvasSize(canvas: SceneCanvas, ratio: () => number) {
  const pixelRatio = () => Math.max(1, Math.min(MAX_RATIO, ratio() || 1));
  const resize = () => {
    const scale = pixelRatio();
    const width = Math.max(1, Math.round(canvas.clientWidth * scale)),
      height = Math.max(1, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  };
  return { pixelRatio, resize };
}

export function createScene(
  canvas: SceneCanvas,
  options: SceneOptions = {},
): Scene {
  const g = canvas.getContext("2d");
  const ratio =
    options.pixelRatio ??
    (() => (typeof devicePixelRatio === "number" ? devicePixelRatio : 1));
  const random = options.random ?? Math.random;
  const effects = createEffects(random);
  const particles = new Particles(effects, options);
  const painter = g ? new ScenePainter(g, options, effects) : undefined;
  const gate = cueGate();
  let destroyed = false,
    last: WorldView | undefined,
    lastMs = -1,
    level = -1,
    rev = 0;

  const { pixelRatio, resize } = canvasSize(canvas, ratio);

  function prepare(view: WorldView, nowMs: number) {
    const dt = lastMs < 0 ? 0 : Math.max(0, Math.min(100, nowMs - lastMs));
    lastMs = nowMs;
    if (view.level !== level) {
      // Another level: the cameras, the sparks and the last view belong to the one before.
      level = view.level;
      painter?.reset();
      effects.clear();
      last = undefined;
    }
    painter?.prepareTile();
    const cues = gate(cuesBetween(last, view), nowMs);
    particles.react(cues, view);
    return { dt, cues };
  }

  return {
    resize,
    draw(view, nowMs, shot) {
      const nothing: Drawn = { cues: [], rev: 0, gas: false };
      if (destroyed || !painter) return nothing;
      const scale = pixelRatio();
      if (
        canvas.width !== Math.max(1, Math.round(canvas.clientWidth * scale)) ||
        canvas.height !== Math.max(1, Math.round(canvas.clientHeight * scale))
      )
        resize();
      const map = LEVELS[view.level];
      if (!map) return nothing;
      const { dt, cues } = prepare(view, nowMs);

      // The local rider's engine: how fast its driven wheel turned since the last frame.
      const mine = view.riders[shot.local],
        was = last?.riders[shot.local];
      const spin = wheelSpin(mine, was, dt);
      rev += (spin - rev) * (1 - Math.exp(-dt / 90));
      if (!mine || mine.status !== "riding" || view.phase !== "racing") rev = 0;

      particles.step(view, map, shot, dt);
      last = view;
      painter.draw(canvas, {
        view,
        map,
        seconds: nowMs / 1000,
        dt,
        shot,
        scale,
      });
      return {
        cues,
        rev,
        gas: !!mine && mine.gas && mine.status === "riding",
      };
    },
    destroy() {
      destroyed = true;
      effects.clear();
      painter?.reset();
    },
  };
}
