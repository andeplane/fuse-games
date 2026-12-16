import type { LabChart } from "./charts.js";
import type { RhythmResult } from "./rhythm.js";
import type { Spectra } from "./spectrum.js";
import type { Tap } from "./taps.js";
import type { LabNote } from "./notes.js";
import type { Span } from "./band.js";

/** The key of the column that shows the tapped rhythm. */
export const TAPPED = "taps";
export const DETECTED = "detected";
export const HEADER = 30;
export const RULER = 58;
export const LANE = 30;
export const CHART_GAP = 10;
export const CURVES = 76;
/** Where a chart's "♪ click" switch starts in its header, from the chart's left edge. */
export const CLICK_X = 56;
export interface Selection {
  start: number;
  end: number;
  lowHz?: number;
  highHz?: number;
  chart?: string;
}
export interface Layout {
  width: number;
  height: number;
  columns: { chart: LabChart; x: number }[];
  curvesX: number;
  specX: number;
  specW: number;
}

export interface Plot {
  canvas: HTMLCanvasElement;
  overview: HTMLCanvasElement;
  layout: Layout;
  charts: readonly LabChart[];
  timing: LabChart["timing"] | undefined;
  showGrid: boolean;
  model: boolean;
  t0: number;
  t1: number;
  topTime: number;
  pxPerSec: number;
  duration: number;
  playhead: number;
  clickTrack: string;
  songId: string;
  rhythm: RhythmResult | undefined;
  spectra: Spectra | undefined;
  onsetScale: number;
  tiles: readonly { canvas: HTMLCanvasElement; from: number; frames: number }[];
  flux: Float32Array | undefined;
  fluxScale: number;
  notes: readonly LabNote[];
  selection: Selection | undefined;
  pickedTap: Tap | undefined;
  showTaps: boolean;
  recordFrom: number | undefined;
  marker: number | undefined;
  band: { lowHz: number; highHz: number } | undefined;
  heard: { below: boolean; band: boolean; above: boolean };
  listening: Span;
  status: string;
  xOfHz: (hz: number) => number;
  yOf: (time: number) => number;
}

export function computeLayout(
  canvas: HTMLCanvasElement,
  charts: readonly LabChart[],
  hidden: ReadonlySet<string>,
): Layout {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  let x = RULER + 6;
  const columns: Layout["columns"] = [];
  for (const chart of charts) {
    if (hidden.has(chart.key)) continue;
    columns.push({ chart, x });
    x += LANE * 4 + CHART_GAP;
  }
  const curvesX = x;
  const specX = curvesX + CURVES + 6;
  return {
    width,
    height,
    columns,
    curvesX,
    specX,
    specW: Math.max(40, width - specX - 4),
  };
}
