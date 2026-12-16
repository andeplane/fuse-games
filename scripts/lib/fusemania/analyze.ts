/**
 * Audio to `Analysis`: the beat grid of a song and, on that grid, what the music does at every slot.
 *
 * Decode, split into three bands, pick onsets with millisecond resolution, follow the pulse (`tempo.ts`), find the
 * beat and the bar (`metre.ts`), fit `#BPMS`, then settle the offset on the attacks themselves and measure how well
 * the finished grid holds: the share of strong onsets on it and the worst drift over any 25 seconds.
 */
import { BINS, STFT_RATE, decodeAudio, type Onset } from "./dsp.js";
import { beatSeconds, encodeSeries, type Analysis } from "./analysis.js";
import type { Metre } from "./metre.js";
import { clarityAt } from "./tempo.js";
import { toneOnsets } from "./onsets.js";
import {
  trackPulse,
  fitGrid,
  gridQuality,
  type Signal,
  type Grid,
} from "./grid.js";
export { bandOnsets, toneOnsets, TONE_LEAD, type ToneOnset } from "./onsets.js";

const percentile = (values: readonly number[], share: number): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[
    Math.min(sorted.length - 1, Math.floor(sorted.length * share))
  ]!;
};

const median = (values: readonly number[]): number => percentile(values, 0.5);

export interface AnalyzeDebug {
  metre: Metre;
  pulsesPerBeat: number;
  pulseHz: number;
  slotShare: readonly number[];
}

function harmonyChange(before: Float64Array, after: Float64Array): number {
  let dot = 0,
    afterPower = 0,
    beforePower = 0;
  for (let pitch = 0; pitch < 12; pitch++) {
    dot += after[pitch]! * before[pitch]!;
    afterPower += after[pitch]! * after[pitch]!;
    beforePower += before[pitch]! * before[pitch]!;
  }
  return afterPower > 0 && beforePower > 0
    ? 1 - dot / Math.sqrt(afterPower * beforePower)
    : 0;
}

/** Choose which of the four bar positions has the strongest energy and harmony changes. */
function findPhraseStart(
  energy: readonly number[],
  barChroma: (bar: number) => Float64Array,
): number {
  const turn = new Array<number>(4).fill(0);
  if (energy.length < 2) return 0;
  let before = barChroma(0);
  for (let bar = 1; bar < energy.length; bar++) {
    const after = barChroma(bar);
    turn[bar % 4]! +=
      Math.abs(energy[bar]! - energy[bar - 1]!) +
      2 * harmonyChange(before, after);
    before = after;
  }
  return turn.indexOf(Math.max(...turn));
}

const PREVIEW_SECONDS = 12;
const PREVIEW_TAIL_SECONDS = 2;

/** Pick the loudest preview on a bar line, with a small preference for phrase starts. */
function selectPreviewBar(
  energy: readonly number[],
  timeOfBar: (bar: number) => number,
  duration: number,
  phrase: number,
): number {
  let sampleBar = 0,
    sampleScore = -1;
  for (let bar = 0; bar < energy.length; bar++) {
    const from = timeOfBar(bar);
    if (from + (PREVIEW_SECONDS + PREVIEW_TAIL_SECONDS) > duration) break;
    let sum = 0,
      count = 0;
    for (
      let other = bar;
      other < energy.length && timeOfBar(other) < from + PREVIEW_SECONDS;
      other++
    ) {
      sum += energy[other]!;
      count++;
    }
    const score = sum / Math.max(1, count) + (bar % 4 === phrase ? 0.03 : 0);
    if (score > sampleScore + 1e-9) {
      sampleScore = score;
      sampleBar = bar;
    }
  }
  return sampleBar;
}

function pitchSeries(
  { harmonic, frames }: Signal,
  { slots, slotOf, reach }: Grid,
) {
  const tones = toneOnsets(harmonic, frames, 0.05);
  const pitch = new Float32Array(slots);
  const toneStrength = new Float32Array(slots);
  for (const tone of tones) {
    const { slot, error } = slotOf(tone.time);
    if (slot < 0 || slot >= slots || Math.abs(error) > reach(slot)) continue;
    if (tone.strength > toneStrength[slot]!) {
      toneStrength[slot] = tone.strength;
      pitch[slot] = 1 + Math.max(0, Math.min(57, Math.round(tone.pitch)));
    }
  }
  return { toneStrength, pitch };
}

function slotSeries(signal: Signal, grid: Grid) {
  const { harmonic, frames } = signal;
  const { slots, slotOf, reach, timing, slotsPerBeat } = grid;

  // Per-slot series.
  const series = (list: readonly Onset[]): Float32Array => {
    const out = new Float32Array(slots);
    for (const onset of list) {
      const { slot, error } = slotOf(onset.time);
      if (slot >= 0 && slot < slots && Math.abs(error) <= reach(slot))
        out[slot] = Math.max(out[slot]!, onset.strength);
    }
    return out;
  };
  const scaled = (values: Float32Array): number[] => {
    const present = [...values].filter((value) => value > 0);
    const strongLevel = percentile(present, 0.9) || 1;
    return [...values].map((value) => (30 * value) / strongLevel);
  };
  const { toneStrength, pitch } = pitchSeries(signal, grid);
  const sustained = new Float32Array(slots);
  for (let slot = 0; slot < slots; slot++) {
    // The sustained sound over the slot: the harmonic spectrogram's magnitude, from the slot to the next.
    const from = beatSeconds(timing(), slot / slotsPerBeat),
      to = beatSeconds(timing(), (slot + 1) / slotsPerBeat);
    const first = Math.max(0, Math.round(from * STFT_RATE)),
      last = Math.min(frames - 1, Math.round(to * STFT_RATE));
    let sum = 0,
      count = 0;
    for (let frame = first; frame <= last; frame++) {
      for (let bin = 0; bin < BINS; bin++) sum += harmonic[frame * BINS + bin]!;
      count++;
    }
    sustained[slot] = count > 0 ? sum / count : 0;
  }
  const loud = percentile([...sustained], 0.95) || 1;
  return { series, scaled, toneStrength, pitch, sustained, loud };
}

function barSeries(
  { loudness, warp, chroma, frames, duration }: Signal,
  { beats, timing }: Grid,
) {
  // Per-bar series.
  const bars = beats / 4;
  const decibels: number[] = [],
    clarity: number[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const from = beatSeconds(timing(), bar * 4),
      to = beatSeconds(timing(), bar * 4 + 4);
    decibels.push(20 * Math.log10(loudness(from, to) + 1e-6));
    let sum = 0;
    for (let i = 0; i < 8; i++)
      sum += clarityAt(warp, from + ((to - from) * (i + 0.5)) / 8);
    clarity.push(sum / 8);
  }
  const top = percentile(decibels, 0.95);
  const energy = decibels.map((value) =>
    Math.max(0, Math.min(1, (value - (top - 24)) / 24)),
  );

  const timeOfBar = (bar: number) => beatSeconds(timing(), bar * 4);
  const barChroma = (bar: number): Float64Array => {
    const out = new Float64Array(12);
    const first = Math.max(0, Math.round(timeOfBar(bar) * STFT_RATE)),
      last = Math.min(frames - 1, Math.round(timeOfBar(bar + 1) * STFT_RATE));
    for (let frame = first; frame <= last; frame++)
      for (let p = 0; p < 12; p++) out[p] = out[p]! + chroma[frame * 12 + p]!;
    return out;
  };
  const phrase = findPhraseStart(energy, barChroma);
  const sampleBar = selectPreviewBar(energy, timeOfBar, duration, phrase);
  return { energy, clarity, phrase, timeOfBar, sampleBar };
}

export function analyzeSamples(
  id: string,
  x: Float32Array,
  debug?: (info: AnalyzeDebug) => void,
): Analysis {
  const signal = trackPulse(x);
  const { onsets, metre, warp, perBeat, duration } = signal;
  const grid = fitGrid(signal);
  const { shareOf, offset, bpms, levels, slotsPerBeat } = grid;
  const { onGrid, considered, chance, drift } = gridQuality(grid, duration);
  const { series, scaled, toneStrength, pitch, sustained, loud } = slotSeries(
    signal,
    grid,
  );
  const { energy, clarity, phrase, timeOfBar, sampleBar } = barSeries(
    signal,
    grid,
  );
  debug?.({
    metre,
    pulsesPerBeat: perBeat,
    pulseHz: warp.f,
    slotShare: shareOf(),
  });
  const round = (value: number, digits: number): number =>
    Number(value.toFixed(digits));
  return {
    id,
    duration: round(duration, 3),
    offset: round(offset, 3),
    bpms,
    slotsPerBeat,
    levels,
    phrase,
    sample: [round(timeOfBar(sampleBar), 3), PREVIEW_SECONDS],
    quality: {
      align: round(onGrid / Math.max(1, considered), 3),
      chance: round(chance, 3),
      driftMs: round(drift * 1000, 1),
      rampMs: round(warp.ramp * 1000, 0),
      pulse: round(median([...warp.clarity]), 2),
      downbeat: round(metre.confidence, 2),
    },
    energy: encodeSeries(energy.map((value) => 61 * value)),
    clarity: encodeSeries(clarity.map((value) => (61 * value) / 0.7)),
    low: encodeSeries(
      scaled(series(onsets.filter((onset) => onset.band === 0))),
    ),
    mid: encodeSeries(
      scaled(series(onsets.filter((onset) => onset.band === 1))),
    ),
    high: encodeSeries(
      scaled(series(onsets.filter((onset) => onset.band === 2))),
    ),
    tone: encodeSeries(scaled(toneStrength)),
    pitch: encodeSeries(pitch),
    level: encodeSeries([...sustained].map((value) => (50 * value) / loud)),
  };
}

export const analyzeFile = (
  id: string,
  file: string,
  debug?: (info: AnalyzeDebug) => void,
): Analysis => analyzeSamples(id, decodeAudio(file), debug);
