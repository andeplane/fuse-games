import { CLICK_X, HEADER, LANE, RULER, type Plot } from "./plot-layout.js";
import { drawNotes } from "./plot-notes.js";
import { drawTiles, drawCurves, drawRhythm } from "./plot-spectrum.js";

export function drawPlot(plot: Plot): void {
  const { canvas, layout } = plot;
  const ratio = window.devicePixelRatio || 1;
  const { width, height } = layout;
  if (
    canvas.width !== Math.round(width * ratio) ||
    canvas.height !== Math.round(height * ratio)
  ) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const g = canvas.getContext("2d")!;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.fillStyle = "#04091a";
  g.fillRect(0, 0, width, height);
  drawTiles(g, plot);
  drawGrid(g, plot);
  drawSeconds(g, plot);
  drawNotes(g, plot);
  drawCurves(g, plot);
  drawBand(g, plot);
  drawRhythm(g, plot);
  drawMarkers(g, plot);
  drawHeader(g, plot);
  drawBandHeader(g, plot);
  drawOverview(plot);
}

function drawGrid(
  g: CanvasRenderingContext2D,
  { timing, layout, t0, t1, yOf, showGrid, pxPerSec }: Plot,
) {
  if (!timing) return;
  const { width } = layout;
  // Beat grid across everything.
  const firstBeat = Math.floor(timing.beatAt(Math.max(t0, -2)) * 4) / 4;
  const lastBeat = timing.beatAt(t1);
  const dense = showGrid && pxPerSec >= 120;
  for (let beat = firstBeat; beat <= lastBeat; beat += 0.25) {
    const y = yOf(timing.timeAt(beat));
    const measure = Math.abs(beat / 4 - Math.round(beat / 4)) < 1e-6;
    const whole = Math.abs(beat - Math.round(beat)) < 1e-6;
    if (!whole && !dense) continue;
    drawBeat(g, { y, beat, whole, measure, width });
  }
}
function drawBeat(
  g: CanvasRenderingContext2D,
  {
    y,
    beat,
    whole,
    measure,
    width,
  }: {
    y: number;
    beat: number;
    whole: boolean;
    measure: boolean;
    width: number;
  },
) {
  g.strokeStyle = measure
    ? "rgba(140,200,255,0.55)"
    : whole
      ? "rgba(140,200,255,0.22)"
      : "rgba(255,226,59,0.13)";
  g.lineWidth = measure ? 1.2 : 1;
  g.beginPath();
  g.moveTo(whole ? RULER - 14 : RULER - 6, y);
  g.lineTo(width, y);
  g.stroke();
  if (measure) {
    g.fillStyle = "#8cc8ff";
    g.font = "10px ui-monospace, monospace";
    g.fillText(`m${Math.round(beat / 4) + 1}`, 4, y - 2);
  }
}

function drawSeconds(
  g: CanvasRenderingContext2D,
  { t0, t1, yOf, pxPerSec }: Plot,
) {
  // Seconds on the ruler.
  g.fillStyle = "#6b7590";
  g.font = "10px ui-monospace, monospace";
  for (let s = Math.ceil(Math.max(0, t0)); s <= t1; s++) {
    const y = yOf(s);
    g.fillRect(RULER - 8, y, 8, 1);
    if (pxPerSec >= 40 || s % 5 === 0)
      g.fillText(
        `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`,
        22,
        y + 10,
      );
  }
}

function drawBand(
  g: CanvasRenderingContext2D,
  { layout, band, listening, heard }: Plot,
) {
  const { height } = layout;
  // The listening band: what is muted is dimmed.
  if (band) {
    const { specX, specW } = layout;
    g.fillStyle = "rgba(4,9,26,0.62)";
    if (!heard.below)
      g.fillRect(specX, HEADER, listening.from - specX, height - HEADER);
    if (!heard.band)
      g.fillRect(
        listening.from,
        HEADER,
        listening.to - listening.from,
        height - HEADER,
      );
    if (!heard.above)
      g.fillRect(
        listening.to,
        HEADER,
        specX + specW - listening.to,
        height - HEADER,
      );
    g.fillStyle = "rgba(59,255,208,0.7)";
    g.fillRect(listening.from - 1, HEADER, 1, height - HEADER);
    g.fillRect(listening.to, HEADER, 1, height - HEADER);
  }
}

function drawMarkers(
  g: CanvasRenderingContext2D,
  {
    pickedTap,
    layout,
    yOf,
    showTaps,
    recordFrom,
    marker,
    playhead,
    charts,
  }: Plot,
) {
  const { height, width } = layout;
  // The selected Custom arrow's moment, as a line across the curves and the spectrogram: drag the arrow (or press
  // W and S) until the line sits on the sound it belongs to.
  if (pickedTap && showTaps) {
    const y = Math.round(yOf(pickedTap.time)) + 0.5;
    if (y > HEADER && y < height) {
      g.strokeStyle = "rgba(120,255,140,0.95)";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(layout.curvesX, y);
      g.lineTo(layout.specX + layout.specW, y);
      g.stroke();
      g.lineWidth = 1;
    }
  }

  // Where recording starts.
  if (recordFrom !== undefined) {
    const ry = yOf(recordFrom);
    g.fillStyle = "#ff2e6e";
    g.fillRect(RULER - 10, ry - 1, width, 2);
    g.font = "bold 10px ui-monospace, monospace";
    g.fillText(`rec from ${recordFrom.toFixed(2)}s`, 2, ry - 4);
  }

  // The marker to come back to.
  if (marker !== undefined) {
    const my = yOf(marker);
    g.fillStyle = "#ffe46b";
    g.fillRect(RULER - 10, my - 1, width, 2);
    g.font = "bold 10px ui-monospace, monospace";
    g.fillText(`x ${marker.toFixed(2)}s`, 2, my + 11);
  }

  // Playhead.
  const py = yOf(playhead);
  g.fillStyle = "#ffffff";
  g.fillRect(RULER - 10, py - 1, width, 2);
  g.fillStyle = "rgba(255,255,255,0.9)";
  g.font = "10px ui-monospace, monospace";
  const beatHere = charts[0]?.timing.beatAt(playhead);
  g.fillText(
    `${playhead.toFixed(2)}s${beatHere !== undefined ? ` b${beatHere.toFixed(2)}` : ""}`,
    2,
    py - 4,
  );
}

function drawHeader(g: CanvasRenderingContext2D, plot: Plot) {
  const { layout, clickTrack, flux } = plot;
  const { width, curvesX } = layout;
  // Header: column labels and the frequency axis.
  g.fillStyle = "#0b1230";
  g.fillRect(0, 0, width, HEADER);
  g.font = "10px ui-monospace, monospace";
  for (const { chart, x } of layout.columns) {
    g.fillStyle = "#cfd8ff";
    g.fillText(chart.label.slice(0, 9), x, 12);
    // The chart's own click: lit when its steps tick during playback.
    const clicking = clickTrack === chart.key;
    g.fillStyle = clicking ? "#ffe46b" : "#6b7590";
    g.fillText(clicking ? "♪ click on" : "♪ click", x + CLICK_X, 12);
    g.fillStyle = "#6b7590";
    for (const [lane, arrow] of ["←", "↓", "↑", "→"].entries())
      g.fillText(arrow, x + lane * LANE + LANE / 2 - 3, 25);
  }
  g.fillStyle = "#3bffd0";
  g.fillText("onset", curvesX, 12);
  g.fillStyle = "#ff6bd5";
  g.fillText(flux ? "band" : "", curvesX + 40, 12);
  drawFrequencyLabels(g, plot);
}

function drawFrequencyLabels(
  g: CanvasRenderingContext2D,
  { layout, xOfHz, model }: Plot,
) {
  const { specX, specW } = layout;
  g.fillStyle = "#cfd8ff";
  let lastLabel = -Infinity;
  for (const hz of [50, 100, 200, 500, 1000, 2000, 4000, 8000]) {
    const x = xOfHz(hz);
    if (x < specX || x > specX + specW - 20 || x - lastLabel < 30) continue;
    lastLabel = x;
    g.fillRect(x, HEADER - 6, 1, 6);
    g.fillText(hz >= 1000 ? `${hz / 1000}k` : String(hz), x + 2, 22);
  }
  g.fillText(model ? "mel bands (Hz) →" : "frequency (Hz) →", specX, 10);
}

function drawBandHeader(
  g: CanvasRenderingContext2D,
  { layout, band, listening, heard, spectra, status }: Plot,
) {
  const { specX } = layout;
  // The listening box, always there, with a handle on each edge. With a band set, the bar shows the three parts:
  // green where the song is heard (stronger on the band), red where it is muted. A click on a part switches it.
  if (band) {
    const part = (
      on: boolean,
      { from, to }: Plot["listening"],
      strong = false,
    ) => {
      g.fillStyle = on
        ? `rgba(59,255,140,${strong ? 0.5 : 0.2})`
        : "rgba(255,70,90,0.42)";
      g.fillRect(from, 1, Math.max(0, to - from), HEADER - 2);
    };
    part(heard.below, { from: specX, to: listening.from });
    part(heard.band, listening, true);
    part(heard.above, { from: listening.to, to: specX + layout.specW });
  } else {
    g.fillStyle = "rgba(59,255,208,0.08)";
    g.fillRect(listening.from, 1, listening.to - listening.from, HEADER - 2);
  }
  g.fillStyle = "#3bffd0";
  g.fillRect(listening.from, 1, 3, HEADER - 2);
  g.fillRect(listening.to - 3, 1, 3, HEADER - 2);
  if (band)
    g.fillText(
      `${Math.round(band.lowHz)}–${Math.round(band.highHz)} Hz`,
      Math.min(listening.from + 6, specX + layout.specW - 150),
      HEADER + 12,
    );
  if (!spectra) {
    g.fillStyle = "#cfd8ff";
    g.fillText(status, specX + 10, HEADER + 30);
  }
}

function drawOverview({
  overview,
  duration,
  spectra,
  onsetScale,
  notes,
  songId,
  topTime,
  layout,
  pxPerSec,
  playhead,
}: Plot) {
  const ratio = window.devicePixelRatio || 1;
  const width = overview.clientWidth;
  const height = overview.clientHeight;
  overview.width = Math.round(width * ratio);
  overview.height = Math.round(height * ratio);
  const g = overview.getContext("2d")!;
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.fillStyle = "#070d24";
  g.fillRect(0, 0, width, height);
  const yAt = (time: number) => (time / duration) * height;
  if (spectra) {
    const step = Math.max(1, Math.floor(spectra.frames / height));
    g.fillStyle = "rgba(59,255,208,0.5)";
    for (let y = 0; y < height; y++) {
      const f = Math.floor((y / height) * spectra.frames);
      let peak = 0;
      for (let i = f; i < Math.min(spectra.frames, f + step); i++)
        peak = Math.max(peak, spectra.onset[i]!);
      g.fillRect(0, y, Math.min(1, peak / onsetScale) * width, 1);
    }
  }
  g.fillStyle = "rgba(59,255,208,0.9)";
  for (const note of notes.filter((n) => n.song === songId))
    g.fillRect(
      width - 5,
      yAt(note.start),
      5,
      Math.max(2, yAt(note.end) - yAt(note.start)),
    );
  g.strokeStyle = "#ffffff";
  g.strokeRect(
    0.5,
    yAt(topTime) + 0.5,
    width - 1,
    Math.max(4, yAt((layout.height - HEADER) / pxPerSec)),
  );
  g.fillStyle = "#ff6bd5";
  g.fillRect(0, yAt(playhead), width, 2);
}
