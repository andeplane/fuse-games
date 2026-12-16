import { WINDOWS } from "../engine/index.js";
import { histogram, meanOf } from "./timing-session.js";
/** One tick as the microphone heard it, for the scope. Values are per bin, `fromMs` is the first bin's time from the tick's sound. */
export interface ScopeTrace {
  fromMs: number;
  binMs: number;
  click: Float32Array;
  key: Float32Array;
  /** Where the finger was and where the game put it, ms from the tick's sound; undefined when no key was heard. */
  trueMs: number | undefined;
  gameMs: number | undefined;
}

/** The judgment windows behind the hit errors, faint: six digits and an alpha, which a canvas needs in full. */
const BAND_COLOURS = [
  "#77ffff38",
  "#ffdd5530",
  "#66ee6628",
  "#6699ff24",
  "#ff66cc20",
];
interface Bars {
  canvas: HTMLCanvasElement;
  draw(
    values: readonly number[],
    spec: {
      min: number;
      max: number;
      bins: number;
      zero?: boolean;
      windows?: boolean;
    },
    more?: { values: readonly number[]; colour: string },
  ): void;
}
export function bars(
  doc: Document,
  { width, height }: { width: number; height: number },
): Bars {
  const canvas = doc.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  canvas.className = "fm-dt-canvas";
  return {
    canvas,
    draw(values, spec, more) {
      const pen = canvas.getContext("2d");
      if (!pen) return;
      const w = canvas.width,
        h = canvas.height,
        x = (value: number) => ((value - spec.min) / (spec.max - spec.min)) * w;
      pen.clearRect(0, 0, w, h);
      if (spec.windows)
        for (let index = WINDOWS.length - 1; index >= 0; index--) {
          const half = WINDOWS[index]!;
          pen.fillStyle = BAND_COLOURS[index]!;
          pen.fillRect(x(-half), 0, x(half) - x(-half), h);
        }
      const draw = (list: readonly number[], colour: string, alpha: number) => {
        const counts = histogram(list, spec.min, spec.max, spec.bins),
          top = Math.max(1, ...counts),
          step = w / spec.bins;
        pen.globalAlpha = alpha;
        pen.fillStyle = colour;
        for (const [index, count] of counts.entries()) {
          const tall = (count / top) * (h - 4);
          if (count) pen.fillRect(index * step + 1, h - tall, step - 2, tall);
        }
        pen.globalAlpha = 1;
      };
      draw(values, "#9ff", 0.9);
      if (more && more.values.length) draw(more.values, more.colour, 0.6);
      if (spec.zero) {
        pen.fillStyle = "#fff";
        pen.fillRect(x(0) - 1, 0, 2, h);
      }
      if (values.length) {
        pen.fillStyle = "#f55";
        pen.fillRect(x(meanOf(values).mean) - 1, 0, 2, h);
      }
    },
  };
}

function traceLine(
  pen: CanvasRenderingContext2D,
  {
    trace,
    x,
    half,
    newest,
  }: {
    trace: ScopeTrace;
    x: (ms: number) => number;
    half: number;
    newest: boolean;
  },
  {
    values,
    colour,
    base,
  }: { values: Float32Array; colour: string; base: number },
) {
  let top = 0;
  for (const value of values) if (value > top) top = value;
  if (top <= 0) return;
  pen.globalAlpha = newest ? 1 : 0.25;
  pen.strokeStyle = colour;
  pen.lineWidth = newest ? 2 : 1;
  pen.beginPath();
  for (let bin = 0; bin < values.length; bin++) {
    const px = x(trace.fromMs + bin * trace.binMs),
      py = base - (values[bin]! / top) * (half - 6);
    if (bin === 0) pen.moveTo(px, py);
    else pen.lineTo(px, py);
  }
  pen.stroke();
}

export function drawScope(
  scope: HTMLCanvasElement,
  traces: readonly ScopeTrace[],
) {
  const pen = scope.getContext("2d");
  if (!pen || scope.hidden) return;
  const w = scope.width,
    h = scope.height,
    from = -120,
    to = 120,
    x = (ms: number) => ((ms - from) / (to - from)) * w;
  pen.clearRect(0, 0, w, h);
  pen.fillStyle = "#fff";
  pen.fillRect(x(0), 0, 1, h);
  const half = h / 2;
  for (const [index, trace] of traces.entries()) {
    const layer = { trace, x, half, newest: index === traces.length - 1 };
    traceLine(pen, layer, {
      values: trace.click,
      colour: "#9ff",
      base: half - 2,
    });
    traceLine(pen, layer, { values: trace.key, colour: "#fd5", base: h - 2 });
    pen.globalAlpha = layer.newest ? 1 : 0.35;
    if (trace.trueMs !== undefined) {
      pen.fillStyle = "#5f8";
      pen.fillRect(x(trace.trueMs) - 1, half, 2, half);
    }
    if (trace.gameMs !== undefined) {
      pen.fillStyle = "#f55";
      pen.fillRect(x(trace.gameMs) - 1, half, 2, half);
    }
  }
  pen.globalAlpha = 1;
}
