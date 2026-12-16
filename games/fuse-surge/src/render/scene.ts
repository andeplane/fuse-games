import type { SurgeView, WorldView } from "../engine/view.js";
import { STEPS_PER_SECOND } from "../engine/view-kit.js";
import { createCueWatch, type Cue } from "./cues.js";
import {
  GATE,
  INK,
  SURGE_CORE,
  TEXT,
  WHITE,
  hexA,
  laneColor,
} from "./palette.js";
import {
  BOARD_WIDTH as W,
  BOARD_HEIGHT as H,
  clamp01,
  createRoundBanner,
  drawBoard,
} from "./scoreboard.js";
import { rider, type Puppet } from "./classic/rider.js";
import { surgeTrim, surgeSlice } from "./classic/surges.js";
import { backdrop, deck } from "./classic/chamber.js";
import { BACK_Y, DEPTH, laneY, sx, Y_SCALE, PX } from "./classic/projection.js";

/**
 * Draws one frame of a Fuse Surge match on a 2D canvas: the deck seen from above and to one side, a lane for each
 * rider running back to front, the pit beyond the deck's edge on the left, the surges sweeping in from the right,
 * the effects and the scoreboard, on a 960 × 540 picture scaled to fit the canvas and centred in it.
 *
 * It keeps no loop, timer or physics of its own: the app calls `draw` from its frame callback with the view to show
 * and the wall clock, and everything cosmetic here (poses, particles, banners, the shake) moves only as far as that
 * clock says. Nothing here feeds back into the match.
 */
export interface SceneCanvas {
  width: number;
  height: number;
  readonly clientWidth: number;
  readonly clientHeight: number;
  getContext(kind: "2d"): CanvasRenderingContext2D | null;
}
export interface SceneOptions {
  /** Fill the play stage with chamber scenery outside the framed deck. */
  fullStage?: () => boolean;
  /** Device pixels per CSS pixel; the window's unless given. */
  pixelRatio?: () => number;
  /** Where the effects' scatter comes from; `Math.random` unless given. */
  random?: () => number;
  /** No shake and calmer banners. */
  reducedMotion?: boolean;
}
export interface Scene {
  resize(): void;
  /**
   * Draws `view` at wall time `nowMs` and returns what happened since the last frame, for the sound. `local` is this
   * device's rider slot, or −1 for a watcher or a shared screen; `names` label the riders by slot.
   */
  draw(
    view: WorldView,
    nowMs: number,
    local: number,
    names?: readonly string[],
  ): readonly Cue[];
  destroy(): void;
}

const MAX_RATIO = 2;
const MAX_FRAME_MS = 100;
const PARTICLE_LIMIT = 400;
/** Above the feet in board pixels, at the rider's chest and above the helmet. */
const HIT_HEIGHT = 30;
const VICTORY_HEIGHT = 60;
const VICTORY_GRAVITY = 500;

function lanesAt(
  g: CanvasRenderingContext2D,
  view: WorldView,
  {
    nowMs,
    dtMs,
    local,
    names,
    puppet,
  }: {
    nowMs: number;
    dtMs: number;
    local: number;
    names: readonly string[];
    puppet: (slot: number) => Puppet;
  },
) {
  // Lanes back to front: each lane's slice of every surge, then its rider, so nearer things cover farther ones.
  const lanes = view.riders.length;
  // Surges are spent once a round is over, and burn out as they leave the deck for the pit.
  const spent = view.phase === "play" ? 1 : 0.35;
  const dim = (surge: SurgeView) => spent * clamp01(1 + surge.x / 110);
  // A bolt runs down one lane and has no carriages on the rails.
  for (const surge of view.surges)
    if (surge.lane < 0) surgeTrim(g, surge, { now: nowMs, dim: dim(surge) });
  for (let lane = 0; lane < lanes; lane++) {
    const y0 = BACK_Y + (DEPTH * lane) / lanes,
      y1 = BACK_Y + (DEPTH * (lane + 1)) / lanes;
    for (const surge of view.surges)
      if (surge.lane < 0 || surge.lane === lane)
        surgeSlice(g, surge, { y0, y1, now: nowMs, dim: dim(surge) });
    const each = view.riders[lane]!;

    rider(g, each, {
      view,
      now: nowMs,
      dtMs,
      local: lane === local,
      name: (names[lane] || "").toUpperCase(),
      puppet,
    });
  }
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  life: number;
  ms: number;
  size: number;
  color: string;
}

interface Burst {
  x: number;
  y: number;
  count: number;
  color: string;
  speed: number;
  up: number;
  gravity?: number;
}
type Spark = (burst: Burst) => void;
function reactions(
  cues: readonly Cue[],
  view: WorldView,
  {
    burst,
    puppet,
    bump,
  }: {
    burst: Spark;
    puppet: (slot: number) => Puppet;
    bump: (amount: number) => void;
  },
) {
  const lanes = view.riders.length;
  const at = (slot: number) => {
    const rider = view.riders[slot]!,
      y = laneY(slot, lanes);
    return { x: sx(rider.x, y), y: y - Math.max(0, rider.y) * Y_SCALE };
  };
  for (const cue of cues)
    switch (cue.kind) {
      case "land": {
        puppet(cue.slot).squash = 1;
        const p = at(cue.slot);
        burst({
          x: p.x,
          y: p.y,
          count: 4,
          color: hexA(TEXT, 0.7),
          speed: 60,
          up: 20,
          gravity: 300,
        });
        break;
      }
      case "jump":
        puppet(cue.slot).squash = -0.8;
        break;
      case "hit": {
        const p = at(cue.slot);
        puppet(cue.slot).flash = 1;
        burst({
          x: p.x,
          y: p.y - HIT_HEIGHT,
          count: 16,
          color: SURGE_CORE,
          speed: 260,
          up: 80,
        });
        burst({
          x: p.x,
          y: p.y - HIT_HEIGHT,
          count: 10,
          color: laneColor(cue.slot),
          speed: 200,
          up: 60,
        });
        bump(cue.out ? 12 : 7);
        break;
      }
      case "recover": {
        const p = at(cue.slot);
        burst({
          x: p.x,
          y: p.y - 20,
          count: 12,
          color: GATE,
          speed: 140,
          up: 120,
          gravity: 200,
        });
        break;
      }
      case "dodge":
        if (cue.streak > 0) puppet(cue.slot).cheer = 0.4;
        break;
      case "round":
        for (const slot of cue.winners) puppet(slot).cheer = 1;
        break;
      case "over":
        for (const slot of cue.winners) {
          puppet(slot).cheer = 1;
          const p = at(slot);
          burst({
            x: p.x,
            y: p.y - VICTORY_HEIGHT,
            count: 40,
            color: laneColor(slot),
            speed: 320,
            up: 220,
            gravity: VICTORY_GRAVITY,
          });
          burst({
            x: p.x,
            y: p.y - VICTORY_HEIGHT,
            count: 20,
            color: WHITE,
            speed: 260,
            up: 200,
            gravity: VICTORY_GRAVITY,
          });
        }
        break;
      default:
        break;
    }
}
function createEffects(random: () => number, calm: boolean) {
  let particles: Particle[] = [];
  let shake = 0;
  const puppets: Puppet[] = [];
  const puppet = (slot: number): Puppet =>
    (puppets[slot] ??= { squash: 0, flash: 0, cheer: 0, spin: 0 });
  const burst: Spark = ({ x, y, count, color, speed, up, gravity = 700 }) => {
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2,
        v = speed * (0.35 + random() * 0.65);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - up,
        gravity,
        life: 0,
        ms: 260 + random() * 380,
        size: random() < 0.5 ? PX : PX * 2,
        color,
      });
    }
    if (particles.length > PARTICLE_LIMIT)
      particles.splice(0, particles.length - PARTICLE_LIMIT);
  };

  const bump = (amount: number) => {
    if (!calm) shake = Math.max(shake, amount);
  };
  function react(cues: readonly Cue[], view: WorldView) {
    reactions(cues, view, { burst, puppet, bump });
  }
  function drawParticles(g: CanvasRenderingContext2D, dtMs: number) {
    particles = particles.filter((p) => (p.life += dtMs) < p.ms);
    for (const p of particles) {
      const dt = dtMs / 1000;
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.fillStyle = p.color.startsWith("#")
        ? hexA(p.color, 1 - p.life / p.ms)
        : p.color;
      g.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
    }
  }

  function offset(dtMs: number) {
    shake = Math.max(0, shake - dtMs / 22);
    const jx = shake ? (random() - 0.5) * shake : 0,
      jy = shake ? (random() - 0.5) * shake : 0;
    return { jx, jy };
  }
  return {
    offset,
    puppet,
    react,
    drawParticles,
    clear() {
      particles = [];
    },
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
  const calm = options.reducedMotion === true;
  let box = { w: -1, h: -1, r: -1 };
  const watch = createCueWatch();
  let lastNow = -1;
  let destroyed = false;
  const banner = createRoundBanner(calm, "classic");
  /** How far the rails' lights have run, deck px: they move with the surges, so the speed can be seen. */
  let flow = 0;
  const effects = createEffects(random, calm);
  const resize = () => {
    const r = Math.min(MAX_RATIO, Math.max(1, ratio())),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    // Setting a canvas's size clears it, so a size that has not changed is left alone.
    if (box.w === w && box.h === h && box.r === r) return;
    box = { w, h, r };
    canvas.width = Math.max(1, Math.round(w * r));
    canvas.height = Math.max(1, Math.round(h * r));
  };
  function frame(g: CanvasRenderingContext2D, dtMs: number) {
    const scale = Math.min(canvas.width / W, canvas.height / H);
    const fullStage = scale > 0 && options.fullStage?.(),
      gutterX = fullStage ? (canvas.width / scale - W) / 2 : 0,
      gutterY = fullStage ? (canvas.height / scale - H) / 2 : 0;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = INK;
    g.fillRect(0, 0, canvas.width, canvas.height);
    const { jx, jy } = effects.offset(dtMs);
    g.setTransform(
      scale,
      0,
      0,
      scale,
      (canvas.width - W * scale) / 2 + jx * scale,
      (canvas.height - H * scale) / 2 + jy * scale,
    );
    g.save();
    g.beginPath();
    g.rect(
      -gutterX - (fullStage ? jx : 0),
      -gutterY - (fullStage ? jy : 0),
      W + 2 * gutterX,
      H + 2 * gutterY,
    );
    g.clip();
    return { gutterX, gutterY };
  }
  const draw: Scene["draw"] = (view, nowMs, local, names = []) => {
    if (destroyed || !g) return [];
    if (box.w !== canvas.clientWidth || box.h !== canvas.clientHeight) resize();
    const dtMs =
      lastNow < 0 ? 0 : Math.min(MAX_FRAME_MS, Math.max(0, nowMs - lastNow));
    lastNow = nowMs;
    const cues = watch(view);
    effects.react(cues, view);
    banner.react(cues, view.round, nowMs, names, GATE);
    flow += view.speed * (dtMs / 1000) * STEPS_PER_SECOND;

    backdrop(g, nowMs, frame(g, dtMs));
    deck(g, view, { now: nowMs, flow });
    lanesAt(g, view, { nowMs, dtMs, local, names, puppet: effects.puppet });
    effects.drawParticles(g, dtMs);
    drawBoard(g, view, nowMs, local, names);
    banner.draw(g, nowMs);
    g.restore();
    return cues;
  };

  return {
    resize,
    draw,
    destroy() {
      destroyed = true;
      effects.clear();
    },
  };
}
