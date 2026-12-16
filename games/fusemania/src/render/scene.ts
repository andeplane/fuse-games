import type { WorldView } from "../engine/view.js";
import { BATTLE_MODE, COLUMNS, type Steps } from "../engine/view-kit.js";
import { drawBoard, type BoardInfo } from "./board.js";
import { createFeedback } from "./feedback.js";
import { drawField, type FieldInfo } from "./field.js";
import {
  fitText,
  fittedText,
  label,
  outlined,
  riderTexts,
  type Frame,
} from "./frame.js";
import {
  layoutFor,
  raceBand,
  type Field,
  type Layout,
  type Race,
} from "./layout.js";
import { BACKGROUND, CYAN, GOLD, MUTED, TEXT, WHITE } from "./palette.js";
import type { CanvasFactory, SceneCanvas, SpriteCanvas } from "./pen.js";
import { drawRace } from "./race.js";
import { PLAIN, scrambleFor } from "./scramble.js";
import { createIcons, createSprites, type SpriteSet } from "./sprites.js";

export { BASE_WINDOW_MS, modsAt, notePlacement, type Mods } from "./mods.js";
export type { CanvasFactory, Pen, SceneCanvas, SpriteCanvas } from "./pen.js";

/**
 * Draws one frame of a Fusemania match on a 2D canvas. A rider's device shows its own field, lit and framed, with the
 * other riders' beside it: their attacks, judgments and combos as they are, their arrows shuffled between the columns
 * (`scramble.ts`) so there is nothing to read off them. A shared screen shows every rider's field as it is, in a row.
 * The live leaderboard is beside the fields.
 *
 * It keeps no loop, timer or clock of its own. The app calls `draw` once per animation frame with the view to show
 * and the song time that is heard right now, and where every note is drawn is worked out from that song time alone,
 * never carried from the frame before: a dropped frame or a slow device changes how often the picture is drawn, not
 * what it shows. What it does remember (`feedback.ts`) is when things were first seen, so a burst or a sliding box
 * can play out; that too advances only with the song time it is given. Nothing here feeds back into the match.
 */
export interface SceneOptions {
  /** No beat pulses, bounces, flashes or shakes of the chrome. The attacks stay: they are the game. */
  reducedMotion?: boolean;
  /**
   * Makes an offscreen canvas for a pre-rendered sprite; in a browser,
   * `(w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }`.
   */
  createCanvas(width: number, height: number): SpriteCanvas;
  /** Device pixels per CSS pixel; the window's unless given. */
  pixelRatio?: () => number;
}
export interface DrawOptions {
  /** The song time to draw, in ms: what is heard right now (already includes the player's visual offset). */
  songMs: number;
  /** The beat at `songMs` (fractional), for beat pulses; and the tempo there. */
  beat: number;
  bpm: number;
  /** The chart each rider plays, by rider slot (`view.players[slot]`). */
  steps: readonly Steps[];
  /** Display names by rider slot. */
  names: readonly string[];
  /** The slot this device plays, or -1 for a watcher or the shared TV. */
  local: number;
  /** Scroll speed: a field's length shows `BASE_WINDOW_MS / speed` milliseconds of song. */
  speed: number;
  /** Arrows fall to targets at the bottom (true) or rise to targets at the top (false, StepMania's classic). */
  down: boolean;
  /** Song title and chart names by slot, for the header line. */
  title: string;
  chartNames: readonly string[];
  /** Each player's session total before this song, by slot: the leaderboard adds the song's score. Leave out for none. */
  totals?: readonly number[];
  totalSongs?: number;
  /** The key that throws the held power-up, as text ("SPACE"), for the prompt. */
  itemKey: string;
  /** CSS pixels at the bottom of the canvas covered by touch buttons (0 when none): the field stays above it. */
  inset?: number;
  /** CSS pixels occupied by the left and right touch controls in a wide phone layout. */
  sideInset?: number;
  /** CSS pixels occupied by the top buttons above a portrait leaderboard. */
  topInset?: number;
  /** CSS pixels on the title bar occupied by the phone's Pause and menu buttons. */
  titleInsets?: { left: number; right: number };
}
const NO_TOTALS: readonly number[] = [];
export interface Scene {
  draw(view: WorldView, options: DrawOptions): void;
  /** Call after the canvas's CSS size (or the screen's pixel ratio) changes. */
  resize(): void;
  destroy(): void;
}

const MAX_RATIO = 3;
const COUNTS = ["", "1", "2", "3"];

function beginFrame(
  frame: Frame,
  plan: Layout,
  view: WorldView,
  shot: DrawOptions,
) {
  const { pen: g } = frame;
  const { width, height, unit } = plan;
  const { songMs } = shot;
  const riders = view.players.length;
  frame.unit = unit;
  frame.songMs = songMs;
  frame.beat = Number.isFinite(shot.beat) ? shot.beat : 0;
  frame.speed = shot.speed;
  frame.down = shot.down;
  frame.battle = view.mode === BATTLE_MODE;
  frame.seed = view.seed;
  frame.itemKey = shot.itemKey;
  frame.multi = riders > 1;

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.globalCompositeOperation = "source-over";
  g.shadowBlur = 0;
  g.textBaseline = "middle";
  g.fillStyle = BACKGROUND;
  g.fillRect(0, 0, width, height);
}

function drawCountIn(
  frame: Frame,
  view: WorldView,
  plan: Layout,
  local: number,
) {
  const { pen: g, songMs } = frame;
  // Before the song: get ready, then three, two, one.
  // Over the rider's own field, or across all of them on a shared screen.
  let first: Field | undefined = plan.fields[0],
    last = plan.fields[plan.fields.length - 1];
  if (local >= 0 && songMs < 0)
    for (let i = 0; i < plan.fields.length; i++)
      if (plan.fields[i]!.slot === local) first = last = plan.fields[i];
  if (songMs < 0 && view.phase !== "over" && first && last) {
    const left = first.x,
      right = last.x + last.col * COLUMNS;
    const x = (left + right) / 2,
      y = (first.laneTop + first.laneBottom) / 2;
    const col = first.col;
    outlined(
      g,
      "GET READY",
      x,
      y - col * 1.1,
      Math.min(col * 0.38, (right - left) / 9.5),
      WHITE,
      right - left,
    );
    const seconds = Math.ceil(-songMs / 1000);
    if (seconds >= 1 && seconds <= 3) {
      const into = seconds + songMs / 1000;
      const pop = frame.calm
        ? 1
        : 1 + 0.5 * (1 - into) * (1 - into) * (1 - into);
      g.globalAlpha = frame.calm ? 1 : Math.min(1, 1.6 - into);
      outlined(
        g,
        COUNTS[seconds]!,
        x,
        y + col * 0.3,
        col * 1.1 * pop,
        GOLD,
        right - left,
      );
      g.globalAlpha = 1;
    }
  }
}

function drawProgress(frame: Frame, view: WorldView, plan: Layout) {
  const { pen: g, songMs, unit } = frame;
  const { width, barHeight: bar } = plan;
  const thick = Math.max(2, Math.round(3 * unit));
  const progress =
    view.phase === "over"
      ? 1
      : view.endMs > 0
        ? Math.max(0, Math.min(1, songMs / view.endMs))
        : 0;
  g.fillStyle = "rgba(54,84,119,0.5)";
  g.fillRect(0, bar - thick, width, thick);
  g.fillStyle = CYAN;
  g.fillRect(0, bar - thick, Math.round(width * progress), thick);
}

function titleLabels() {
  return { title: fittedText(), chart: fittedText() };
}

function drawTitle(
  frame: Frame,
  shot: DrawOptions,
  plan: Layout,
  local: number,
  { title, chart }: ReturnType<typeof titleLabels>,
) {
  const { pen: g, unit } = frame;
  const { width } = plan;
  // The title bar, with the song's progress along its bottom edge.
  const pad = Math.round(8 * unit),
    size = Math.round(8 * unit),
    bar = plan.barHeight;
  const named = local >= 0 ? (shot.chartNames[local] ?? "") : "";
  const titleLeft = pad + (shot.titleInsets?.left ?? 0) * unit;
  const titleRight = width - pad - (shot.titleInsets?.right ?? 0) * unit;
  const titleWidth = Math.max(1, titleRight - titleLeft);
  g.globalAlpha = 1;
  label(
    g,
    fitText(title, shot.title, 64),
    titleLeft,
    bar * 0.42,
    size,
    TEXT,
    "left",
    titleWidth * (named ? 0.62 : 1),
  );
  if (named)
    label(
      g,
      fitText(chart, named, 24),
      titleRight,
      bar * 0.42,
      size,
      MUTED,
      "right",
      titleWidth * 0.34,
    );
}

function localGap(
  view: WorldView,
  slot: number,
  feedback: ReturnType<typeof createFeedback>,
) {
  const riders = view.players.length;
  const player = view.players[slot]!,
    rider = feedback.riders[slot]!;
  let current = Number.NaN;
  // How far ahead of second place, or behind the leader: from the scores as shown, so it rolls with them.
  // The rolling scores can cross a moment after the places have: the sign is the place's.
  const leads = player.place === 1,
    rival = leads ? 2 : 1;
  for (let other = 0; other < riders; other++)
    if (other !== slot && view.players[other]!.place === rival) {
      const gap =
        Math.round(rider.score) - Math.round(feedback.riders[other]!.score);
      current = leads ? Math.max(0, gap) : Math.min(0, gap);
    }
  return current;
}

function fieldDrawState() {
  const feedback = createFeedback();
  const sets = new Map<number, SpriteSet>();
  const texts = Array.from({ length: 5 }, riderTexts);
  const fieldInfo: FieldInfo = {
    name: "",
    chart: "",
    local: false,
    marked: false,
    columns: PLAIN,
    texts: texts[0]!,
    gap: Number.NaN,
    banner: 0,
    bannerAt: 0,
    standing: false,
  };
  return { feedback, sets, texts, fieldInfo };
}
type FieldDrawState = ReturnType<typeof fieldDrawState>;
function drawColumns(
  frame: Frame,
  view: WorldView,
  shot: DrawOptions,
  plan: Layout,
  local: number,
  state: FieldDrawState,
) {
  const { feedback, sets, texts, fieldInfo } = state;
  const riders = view.players.length;
  for (let i = 0; i < plan.fields.length; i++) {
    const field = plan.fields[i]!,
      slot = field.slot;
    const player = view.players[slot],
      rider = feedback.riders[slot],
      set = sets.get(field.col);
    if (!player || !rider || !set) continue;
    fieldInfo.name = shot.names[slot] ?? "";
    fieldInfo.chart = shot.chartNames[slot] ?? "";
    fieldInfo.local = slot === local;
    // On a rider's device its own field is marked out and the others' arrows are shuffled.
    fieldInfo.marked = slot === local && plan.fields.length > 1;
    fieldInfo.columns =
      local < 0 || slot === local ? PLAIN : scrambleFor(view.seed);
    fieldInfo.texts = texts[slot] ?? texts[0]!;
    fieldInfo.banner = feedback.banner;
    fieldInfo.bannerAt = feedback.bannerAt;
    fieldInfo.gap = Number.NaN;
    // The standing lights: on a rider's own field, and on every field of a shared screen.
    fieldInfo.standing = riders > 1 && (local < 0 || slot === local);
    if (slot === local && riders > 1) {
      fieldInfo.gap = localGap(view, slot, feedback);
    }
    drawField(frame, set, field, player, shot.steps[slot], rider, fieldInfo);
  }
}

function layoutCache(
  canvas: SceneCanvas,
  sets: FieldDrawState["sets"],
  factory: CanvasFactory,
) {
  let layout: Layout | undefined,
    laidRiders = -1,
    laidLocal = -2,
    laidInset = -1,
    laidSide = -1,
    laidTop = -1;
  /** The layout for this many riders, and the sprites its fields are drawn with: remade only when something changed. */
  function laid(
    unit: number,
    riders: number,
    local: number,
    shot: DrawOptions,
  ): Layout {
    const inset = Math.max(0, shot.inset ?? 0),
      side = shot.sideInset ?? 0,
      top = shot.topInset ?? 0;
    if (
      layout &&
      laidRiders === riders &&
      laidLocal === local &&
      laidInset === inset &&
      laidSide === side &&
      laidTop === top
    )
      return layout;
    layout = layoutFor(
      canvas.width,
      canvas.height,
      riders,
      local,
      inset,
      unit,
      side,
      top,
    );
    laidRiders = riders;
    laidLocal = local;
    laidInset = inset;
    laidSide = side;
    laidTop = top;
    for (const size of [...sets.keys()])
      if (!layout.fields.some((field) => field.col === size)) sets.delete(size);
    for (const field of layout.fields)
      if (!sets.has(field.col))
        sets.set(field.col, createSprites(factory, field.col));
    return layout;
  }
  return {
    laid,
    clear() {
      layout = undefined;
    },
  };
}

export function createScene(canvas: SceneCanvas, options: SceneOptions): Scene {
  const g = canvas.getContext("2d");
  const factory: CanvasFactory = (width, height) =>
    options.createCanvas(width, height);
  const ratio =
    options.pixelRatio ??
    (() => (typeof devicePixelRatio === "number" ? devicePixelRatio : 1));
  const columns = fieldDrawState();
  const { feedback, sets, texts } = columns;
  const icons = createIcons(factory);
  const labels = titleLabels();
  const plans = layoutCache(canvas, sets, factory);
  let destroyed = false,
    unit = 1;

  const frame: Frame | undefined = g
    ? {
        pen: g,
        unit: 1,
        songMs: 0,
        beat: 0,
        speed: 1,
        down: false,
        calm: options.reducedMotion === true,
        battle: false,
        seed: 0,
        itemKey: "",
        multi: false,
        icons,
      }
    : undefined;
  const band: Race = { x: 0, y: 0, width: 0, height: 0 };
  const boardInfo: BoardInfo = {
    names: [],
    chartNames: [],
    totals: [],
    totalSongs: 1,
    local: -1,
    texts,
  };

  function resize(): void {
    if (destroyed) return;
    const now = ratio();
    unit = Math.max(0.5, Math.min(MAX_RATIO, now > 0 ? now : 1));
    const width = Math.max(0, Math.round(canvas.clientWidth * unit)),
      height = Math.max(0, Math.round(canvas.clientHeight * unit));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    plans.clear();
  }

  resize();

  return {
    resize,
    draw(view, shot) {
      if (destroyed) return;
      const songMs = shot.songMs;
      feedback.observe(view, shot.steps, songMs, shot.local);
      if (!g || !frame || canvas.width <= 0 || canvas.height <= 0) return;
      const riders = view.players.length;
      const local = shot.local >= 0 && shot.local < riders ? shot.local : -1;
      const plan = plans.laid(unit, riders, local, shot);
      beginFrame(frame, plan, view, shot);
      if (plan.panel) {
        boardInfo.names = shot.names;
        boardInfo.chartNames = shot.chartNames;
        boardInfo.totals = shot.totals ?? NO_TOTALS;
        boardInfo.totalSongs = shot.totalSongs ?? 1;
        boardInfo.local = local;
        drawBoard(frame, plan.panel, view, feedback, boardInfo);
      }

      drawColumns(frame, view, shot, plan, local, columns);
      const race = raceBand(plan, local, shot.down, band);
      if (race) drawRace(frame, race, view, feedback.riders, shot.steps, local);

      drawTitle(frame, shot, plan, local, labels);
      drawProgress(frame, view, plan);
      drawCountIn(frame, view, plan, local);
    },
    destroy() {
      destroyed = true;
      plans.clear();
      sets.clear();
      icons.clear();
    },
  };
}
