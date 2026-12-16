import {
  HEADER,
  LANE,
  RULER,
  TAPPED,
  type Selection,
  type Plot,
} from "./plot-layout.js";
import type { PlacedNote } from "./charts.js";
import type { LabNote } from "./notes.js";
import { tapGridBeat } from "./taps.js";
import { quantOf as gameQuantOf } from "../render/palette.js";
import type { SpriteCanvas } from "../render/pen.js";
import {
  createSprites,
  type Sprite,
  type SpriteSet,
} from "../render/sprites.js";

export function drawNotes(g: CanvasRenderingContext2D, plot: Plot) {
  const { layout, yOf, selection, pickedTap, t0, t1, songId, notes } = plot;
  const { height } = layout;
  // Notes and the selection, under the arrows.
  for (const note of notes.filter((n) => n.song === songId))
    drawSavedNote(g, plot, note);
  if (selection)
    drawSpan(g, plot, selection, {
      fill: "rgba(255,107,213,0.14)",
      stroke: "#ff6bd5",
      dashed: true,
    });

  // Charts.
  for (const { chart, x } of layout.columns) {
    g.fillStyle = "rgba(255,255,255,0.03)";
    g.fillRect(x, HEADER, LANE * 4, height - HEADER);
    for (let lane = 1; lane < 4; lane++) {
      g.fillStyle = "rgba(255,255,255,0.05)";
      g.fillRect(x + lane * LANE, HEADER, 1, height - HEADER);
    }
    for (const note of visibleNotes(chart.notes, t0 - 2, t1))
      drawNote(g, yOf, note, x, chart.key === TAPPED);
    if (chart.key === TAPPED && pickedTap) {
      // The picked tap, ringed.
      g.strokeStyle = "#ffffff";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(
        x + pickedTap.column * LANE + LANE / 2,
        yOf(pickedTap.time),
        LANE * 0.62,
        0,
        Math.PI * 2,
      );
      g.stroke();
      g.lineWidth = 1;
    }
  }
}

function drawSpan(
  g: CanvasRenderingContext2D,
  { layout, yOf, xOfHz }: Plot,
  span: Selection | LabNote,
  { fill, stroke, dashed }: { fill: string; stroke: string; dashed: boolean },
): void {
  const y0 = yOf(span.start);
  const y1 = Math.max(y0 + 2, yOf(span.end));
  let x0 = RULER - 10;
  let x1 = layout.width;
  if (span.lowHz !== undefined && span.highHz !== undefined) {
    x0 = xOfHz(span.lowHz);
    x1 = xOfHz(span.highHz);
  } else if (span.chart) {
    const column = layout.columns.find((c) => c.chart.label === span.chart);
    if (column) {
      x0 = column.x - 3;
      x1 = column.x + LANE * 4 + 3;
    }
  }
  g.fillStyle = fill;
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.strokeStyle = stroke;
  g.setLineDash(dashed ? [4, 3] : []);
  g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0 - 1, y1 - y0 - 1);
  g.setLineDash([]);
}

/** A saved note on the canvas: its rectangle, and what was written about it on a label at its top. */
function drawSavedNote(
  g: CanvasRenderingContext2D,
  plot: Plot,
  note: LabNote,
): void {
  const { layout, yOf, xOfHz } = plot;
  if (yOf(note.end) < HEADER || yOf(note.start) > layout.height) return;
  if (note.lowHz !== undefined) {
    // A note on a frequency band also marks its time span across the charts, the Custom one included.
    const y0 = yOf(note.start);
    const y1 = Math.max(y0 + 2, yOf(note.end));
    g.fillStyle = "rgba(59,255,208,0.1)";
    g.fillRect(RULER - 10, y0, layout.curvesX - RULER + 10, y1 - y0);
    g.fillStyle = "rgba(59,255,208,0.6)";
    g.fillRect(RULER - 10, y0, layout.curvesX - RULER + 10, 1);
    g.fillRect(RULER - 10, y1 - 1, layout.curvesX - RULER + 10, 1);
  }
  g.lineWidth = 2;
  drawSpan(g, plot, note, {
    fill: "rgba(59,255,208,0.16)",
    stroke: "#3bffd0",
    dashed: false,
  });
  g.lineWidth = 1;
  const words = [note.text, ...note.tags].filter(Boolean).join(" · ");
  if (!words) return;
  const banded = note.lowHz !== undefined && note.highHz !== undefined;
  const x = banded ? xOfHz(note.lowHz!) : layout.curvesX;
  g.font = "11px ui-sans-serif, system-ui, sans-serif";
  const room = layout.width - x - 12;
  let label = words;
  while (label.length > 4 && g.measureText(label).width > room)
    label = `${label.slice(0, -4)}…`;
  const y = Math.max(HEADER + 2, yOf(note.start) + 2);
  g.fillStyle = "rgba(4,9,26,0.85)";
  g.fillRect(x + 2, y, g.measureText(label).width + 10, 16);
  g.fillStyle = "#3bffd0";
  g.fillText(label, x + 7, y + 12);
}

function visibleNotes(
  list: readonly PlacedNote[],
  from: number,
  to: number,
): PlacedNote[] {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.time < from) lo = mid + 1;
    else hi = mid;
  }
  const out: PlacedNote[] = [];
  for (let i = lo; i < list.length && list[i]!.time <= to; i++)
    out.push(list[i]!);
  // Holds that started before the window.
  for (const note of list)
    if (note.endTime !== undefined && note.time < from && note.endTime >= from)
      out.push(note);
  return out;
}

function drawNote(
  g: CanvasRenderingContext2D,
  yOf: Plot["yOf"],
  note: PlacedNote,
  x: number,
  tapped = false,
): void {
  const cx = x + note.column * LANE + LANE / 2;
  const y = yOf(note.time);
  const set = gameSprites();
  if (note.kind === "mine") {
    blit(g, set.mines[0]!, cx, y);
    return;
  }
  if (note.endTime !== undefined) {
    g.fillStyle =
      note.kind === "roll" ? "rgba(255,155,59,0.55)" : "rgba(59,255,120,0.45)";
    g.fillRect(cx - LANE * 0.22, y, LANE * 0.44, yOf(note.endTime) - y);
  }
  // The game's own arrow for this beat and lane.
  // A tapped note is never exactly on the grid: it takes the colour of the subdivision it most plausibly means.
  const sprite =
    set.arrows[gameQuantOf(tapped ? tapGridBeat(note.beat) : note.beat)]?.[
      note.column
    ];
  if (sprite) blit(g, sprite, cx, y);
}

/** The game's note sprites at the lab's lane width, redrawn when the screen's pixel ratio changes. */
const spriteElements = new WeakMap<SpriteCanvas, HTMLCanvasElement>();
let spriteSet: SpriteSet | undefined;
let spriteRatio = 0;
function gameSprites(): SpriteSet {
  const ratio = window.devicePixelRatio || 1;
  if (!spriteSet || spriteRatio !== ratio) {
    spriteRatio = ratio;
    spriteSet = createSprites((width, height) => {
      const element = document.createElement("canvas");
      element.width = width;
      element.height = height;
      spriteElements.set(element, element);
      return element;
    }, LANE * ratio);
  }
  return spriteSet;
}
/** Draws a sprite (device pixels) centred on a point in the lab's CSS pixels. */
function blit(
  g: CanvasRenderingContext2D,
  sprite: Sprite,
  cx: number,
  cy: number,
): void {
  const image = spriteElements.get(sprite.canvas);
  if (!image) return;
  const size = sprite.size / spriteRatio;
  g.drawImage(image, cx - size / 2, cy - size / 2, size, size);
}
