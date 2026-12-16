import { WINDOWS } from "../engine/index.js";
import { blit } from "../render/frame.js";
import { BASE_WINDOW_MS } from "../render/mods.js";
import { CYAN, hexA } from "../render/palette.js";
import type { Pen } from "../render/pen.js";
import { createSprites, type SpriteSet } from "../render/sprites.js";
import { beatS } from "./click-track.js";
import type { FrameLead } from "./frame-lead.js";
import type { Prefs } from "./prefs.js";
import { RUN_COUNT_IN, type Run, type TimingState } from "./timing-run.js";
import type { TimingScreenDeps } from "./timing-screen.js";

/** How long a tap lights the target, and how long its burst lasts, ms. */
export const LIT_MS = 90,
  BURST_MS = 260;
/** The column whose arrow the lane shows: up. */
export const ARROW = 2;

function sizeLane(canvas: HTMLCanvasElement, win: Window) {
  const ratio = win.devicePixelRatio || 1,
    width = Math.round(canvas.clientWidth * ratio),
    height = Math.round(canvas.clientHeight * ratio);
  if (width < 2 || height < 2) return;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const cell = Math.round(Math.min(width * 0.62, height * 0.2, 132 * ratio));
  return { width, height, cell };
}

function laneLayout(
  { width, height, cell }: { width: number; height: number; cell: number },
  prefs: Prefs,
) {
  const x = width / 2,
    edge = cell * 0.85,
    target = prefs.down ? height - edge : edge,
    perMs = (height - edge) / (BASE_WINDOW_MS / prefs.speed);
  return { x, target, perMs, prefs };
}

function drawArrows(
  pen: Pen,
  sprites: SpriteSet,
  { x, target, perMs, prefs }: ReturnType<typeof laneLayout>,
  run: Run,
  drawn: number,
) {
  const beat = beatS(run.bpm) * 1000,
    reach = WINDOWS[WINDOWS.length - 1]!;
  const first = Math.max(0, Math.ceil((drawn - reach) / beat)),
    to = Math.min(
      RUN_COUNT_IN + run.ticks - 1,
      Math.floor((drawn + BASE_WINDOW_MS / prefs.speed + 200) / beat),
    );
  for (let index = first; index <= to; index++) {
    if (run.hit.has(index)) continue;
    const ahead = index * beat - drawn,
      y = target + (prefs.down ? -ahead : ahead) * perMs,
      // A tick nobody tapped goes on past the target and fades out with the last window.
      fade = ahead < 0 ? 1 + ahead / reach : 1;
    // The lead-in's arrows are another colour and fainter: they are not counted.
    blit(
      pen,
      sprites.arrows[index < RUN_COUNT_IN ? 3 : 0]![ARROW]!,
      x,
      y,
      index < RUN_COUNT_IN ? fade * 0.55 : fade,
      1,
      0,
    );
  }
}

function drawBurst(
  pen: Pen,
  sprites: SpriteSet,
  { x, target }: ReturnType<typeof laneLayout>,
  last: Run["last"],
  now: number,
) {
  if (!last || !(now - last.at < BURST_MS)) return;
  const t = (now - last.at) / BURST_MS;
  pen.globalCompositeOperation = "lighter";
  blit(pen, sprites.glows[last.judgment]!, x, target, (1 - t) * 0.65, 1, 0);
  blit(pen, sprites.bursts[last.judgment]!, x, target, 1 - t, 1 + 0.5 * t, 0);
  pen.globalCompositeOperation = "source-over";
}

function drawReceptor(
  pen: Pen,
  sprites: SpriteSet,
  { width, height, cell }: NonNullable<ReturnType<typeof sizeLane>>,
  { x, target }: ReturnType<typeof laneLayout>,
  lit: boolean,
) {
  pen.setTransform(1, 0, 0, 1, 0, 0);
  pen.globalAlpha = 1;
  pen.clearRect(0, 0, width, height);
  pen.fillStyle = hexA(CYAN, 0.07);
  pen.fillRect(x - cell * 0.62, 0, cell * 1.24, height);
  blit(
    pen,
    (lit ? sprites.lit : sprites.receptors)[ARROW]!,
    x,
    target,
    1,
    1,
    0,
  );
}
export function createTimingLane(
  deps: TimingScreenDeps,
  canvas: HTMLCanvasElement,
  frameLead: FrameLead,
  state: TimingState,
) {
  let sprites: SpriteSet | undefined;
  return function drawLane(heard: number | undefined, now: number) {
    const pen: Pen | null = canvas.getContext("2d");
    if (!pen) return;
    const size = sizeLane(canvas, deps.win);
    if (!size) return;
    const { cell } = size;
    if (sprites?.cell !== Math.max(2, cell))
      sprites = createSprites(deps.createCanvas, cell);
    const layout = laneLayout(size, deps.prefs());
    const { prefs } = layout;
    const { litUntil, run } = state;
    drawReceptor(pen, sprites, size, layout, now < litUntil);
    if (run && heard !== undefined) {
      // The frame is seen a refresh after it starts: the arrows are drawn where the sound will be then.
      drawArrows(
        pen,
        sprites,
        layout,
        run,
        heard + frameLead.ms + prefs.visualMs,
      );
    }
    drawBurst(pen, sprites, layout, run?.last, now);
    pen.globalAlpha = 1;
  };
}
