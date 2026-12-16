import {
  BINS,
  FINE_RATE,
  STFT_RATE,
  binHz,
  envelope,
  lowpassZeroPhase,
  movingMean,
  onsetFunction,
  pickOnsets,
  type Onset,
} from "./dsp.js";
import type { BandOnset } from "./tempo.js";

/** Onsets in the low (under 150 Hz), mid and high (over 2.5 kHz) bands, in time order. */
export function bandOnsets(x: Float32Array, threshold: number): BandOnset[] {
  const low = lowpassZeroPhase(x, 150);
  const body = lowpassZeroPhase(x, 2500);
  const mid = new Float32Array(x.length),
    high = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    mid[i] = body[i]! - low[i]!;
    high[i] = x[i]! - body[i]!;
  }
  const pick = (signal: Float32Array, boxMs: number, band: 0 | 1 | 2) =>
    pickOnsets(
      onsetFunction(envelope(signal, boxMs)),
      FINE_RATE,
      30,
      threshold,
    ).map((onset) => ({ ...onset, band }));
  // The low band needs a window of two periods of its lowest notes to be an envelope and not the waveform.
  return [...pick(low, 20, 0), ...pick(mid, 6, 1), ...pick(high, 6, 2)].sort(
    (a, b) => a.time - b.time,
  );
}

export interface ToneOnset extends Onset {
  /** Where the new sound sits, in semitones above 150 Hz. */
  pitch: number;
}

/**
 * How long before a sustained note's true start its onset is detected: the spectrogram frame that first overlaps
 * the note already rises. Measured on synthetic tones (see `selfTest`).
 */
export const TONE_LEAD = 0.012;

/** Onsets of sustained sound (a note or chord that was not there before), with where in pitch it appeared. */
export function toneOnsets(
  harmonic: Float32Array,
  frames: number,
  threshold: number,
): ToneOnset[] {
  const root = new Float32Array(harmonic.length);
  for (let i = 0; i < harmonic.length; i++) root[i] = Math.sqrt(harmonic[i]!);
  const level = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    let sum = 0;
    for (let bin = 0; bin < BINS; bin++) sum += root[frame * BINS + bin]!;
    level[frame] = sum;
  }
  const local = movingMean(level, Math.round(1.5 * STFT_RATE));
  let total = 0;
  for (const value of level) total += value;
  const floor = (0.08 * total) / Math.max(1, frames) + 1e-9;
  const flux = new Float32Array(frames);
  for (let frame = 1; frame < frames - 1; frame++) {
    let rise = 0;
    for (let bin = 0; bin < BINS; bin++) {
      const change =
        root[(frame + 1) * BINS + bin]! - root[(frame - 1) * BINS + bin]!;
      if (change > 0) rise += change;
    }
    flux[frame] = rise / (local[frame]! + floor);
  }
  return pickOnsets(flux, STFT_RATE, 50, threshold).map((onset) => {
    const frame = Math.min(
      frames - 3,
      Math.max(2, Math.round(onset.time * STFT_RATE)),
    );
    let weight = 0,
      sum = 0;
    for (let bin = 0; bin < BINS; bin++) {
      const change =
        root[(frame + 2) * BINS + bin]! - root[(frame - 2) * BINS + bin]!;
      if (change <= 0) continue;
      weight += change * change;
      sum += change * change * 12 * Math.log2(binHz(bin) / 150);
    }
    return {
      time: onset.time + TONE_LEAD,
      strength: onset.strength,
      pitch: weight > 0 ? sum / weight : 0,
    };
  });
}
