import { CURVES, HEADER, type Plot } from "./plot-layout.js";
import {
  FRAMES_PER_SECOND,
  MEL_BANDS,
  quantile,
  type Spectra,
} from "./spectrum.js";

/** A neon magma: black, violet, magenta, orange, pale yellow. */
const COLOUR_STOPS: [number, number, number, number][] = [
  [0, 4, 6, 18],
  [0.25, 48, 10, 92],
  [0.5, 170, 30, 150],
  [0.75, 255, 120, 60],
  [1, 255, 245, 190],
];
const LUT = (() => {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    const upper = COLOUR_STOPS.findIndex(([at]) => at >= v);
    const b = COLOUR_STOPS[Math.max(1, upper)]!;
    const a = COLOUR_STOPS[Math.max(0, upper - 1)]!;
    const f = b[0] === a[0] ? 0 : (v - a[0]) / (b[0] - a[0]);
    for (let c = 0; c < 3; c++)
      lut[i * 3 + c] = a[c + 1]! + (b[c + 1]! - a[c + 1]!) * f;
  }
  return lut;
})();

export function spectrumTiles(spectra: Spectra, model: boolean, floor: number) {
  const values = model ? spectra.model : spectra.detail;
  const bins = model ? MEL_BANDS : spectra.detailBins;
  const high = quantile(values, 0.997);
  const low = quantile(values, floor);
  const span = Math.max(1e-6, high - low);
  const tiles: Plot["tiles"][number][] = [];
  for (let from = 0; from < spectra.frames; from += 4096) {
    const frames = Math.min(4096, spectra.frames - from);
    const tile = document.createElement("canvas");
    tile.width = bins;
    tile.height = frames;
    const context = tile.getContext("2d")!;
    const image = context.createImageData(bins, frames);
    for (let f = 0; f < frames; f++)
      for (let b = 0; b < bins; b++) {
        const v = (values[(from + f) * bins + b]! - low) / span;
        const i = Math.max(0, Math.min(255, Math.round(v * 255)));
        const o = (f * bins + b) * 4;
        image.data[o] = LUT[i * 3]!;
        image.data[o + 1] = LUT[i * 3 + 1]!;
        image.data[o + 2] = LUT[i * 3 + 2]!;
        image.data[o + 3] = 255;
      }
    context.putImageData(image, 0, 0);
    tiles.push({ canvas: tile, from, frames });
  }
  return tiles;
}

export function drawTiles(
  g: CanvasRenderingContext2D,
  { layout, tiles, t0, t1, yOf, pxPerSec }: Plot,
) {
  const { height } = layout;
  // Spectrogram.
  const { specX, specW } = layout;
  g.save();
  g.beginPath();
  g.rect(specX, HEADER, specW, height - HEADER);
  g.clip();
  g.imageSmoothingEnabled = true;
  for (const tile of tiles) {
    const top = tile.from / FRAMES_PER_SECOND - 0.5 / FRAMES_PER_SECOND;
    const bottom = top + tile.frames / FRAMES_PER_SECOND;
    if (bottom < t0 || top > t1) continue;
    g.drawImage(tile.canvas, specX, yOf(top), specW, (bottom - top) * pxPerSec);
  }
  g.restore();
}

export function drawCurves(g: CanvasRenderingContext2D, plot: Plot) {
  const { layout, spectra, flux, fluxScale, onsetScale } = plot;
  const { height } = layout;
  // Curves: ChartNet's onset strength (cyan) and the selected band's flux (pink).
  const { curvesX } = layout;
  g.fillStyle = "rgba(255,255,255,0.025)";
  g.fillRect(curvesX, HEADER, CURVES, height - HEADER);
  if (spectra) drawCurve(g, plot, spectra.onset, onsetScale, "#3bffd0");
  if (flux) drawCurve(g, plot, flux, fluxScale, "#ff6bd5");
}

function drawCurve(
  g: CanvasRenderingContext2D,
  { layout, t0, t1, yOf }: Plot,
  values: Float32Array,
  scale: number,
  colour: string,
): void {
  const { curvesX } = layout;
  const from = Math.max(0, Math.floor(t0 * FRAMES_PER_SECOND));
  const to = Math.min(values.length - 1, Math.ceil(t1 * FRAMES_PER_SECOND));
  g.strokeStyle = colour;
  g.globalAlpha = 0.85;
  g.beginPath();
  for (let f = from; f <= to; f++) {
    const x = curvesX + 2 + Math.min(1.2, values[f]! / scale) * (CURVES - 6);
    const y = yOf(f / FRAMES_PER_SECOND);
    if (f === from) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  g.globalAlpha = 1;
}

export function drawRhythm(g: CanvasRenderingContext2D, plot: Plot) {
  const { rhythm, layout } = plot;
  if (!rhythm) return;

  g.save();
  g.beginPath();
  g.rect(layout.specX, HEADER, layout.specW, layout.height - HEADER);
  g.clip();
  g.strokeStyle = "rgba(255,255,255,0.8)";
  g.lineWidth = 1.5;
  g.beginPath();
  drawPitch(g, plot, rhythm);
  drawEvents(g, plot, rhythm);
  g.restore();
}
function drawPitch(
  g: CanvasRenderingContext2D,
  { t0, t1, xOfHz, yOf }: Plot,
  rhythm: NonNullable<Plot["rhythm"]>,
) {
  const { start, end } = rhythm.options;
  let previousHz = 0;
  for (
    let frame = Math.max(
      rhythm.fromFrame,
      Math.floor(Math.max(start, t0) * FRAMES_PER_SECOND),
    );
    frame <=
    Math.min(
      Math.ceil(Math.min(end, t1) * FRAMES_PER_SECOND),
      rhythm.fromFrame + rhythm.pitch.length - 1,
    );
    frame++
  ) {
    const hz = rhythm.pitch[frame - rhythm.fromFrame]!;
    if (hz > 0) {
      const x = xOfHz(hz),
        y = yOf(frame / FRAMES_PER_SECOND);
      if (!previousHz || Math.abs(Math.log2(hz / previousHz)) > 0.3)
        g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    previousHz = hz;
  }
  g.stroke();
}
function drawEvents(
  g: CanvasRenderingContext2D,
  { t0, t1, layout, xOfHz, yOf }: Plot,
  rhythm: NonNullable<Plot["rhythm"]>,
) {
  for (const event of rhythm.events) {
    if (event.time < t0 || event.time > t1) continue;
    const y = yOf(event.time);
    g.strokeStyle =
      event.kind === "pitch"
        ? "rgba(255,226,59,0.45)"
        : "rgba(255,174,91,0.45)";
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(layout.specX, y);
    g.lineTo(layout.specX + layout.specW, y);
    g.stroke();
    g.fillStyle = event.kind === "pitch" ? "#ffe23b" : "#ffae5b";
    const x = event.hz > 0 ? xOfHz(event.hz) : layout.specX + 6;
    if (event.kind === "pitch") g.fillRect(x - 3, y - 3, 6, 6);
    else {
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
    }
  }
}
