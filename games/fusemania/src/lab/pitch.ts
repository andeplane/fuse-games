import {
  BINS_PER_OCTAVE,
  detailBinAt,
  detailHz,
  FRAMES_PER_SECOND as FPS,
} from "./spectrum.js";
import type { Observation, RhythmResult } from "./rhythm.js";

interface Peak {
  bin: number;
  score: number;
  cost: number;
  previous: number;
}
export const median = (values: number[]): number => {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
};

// Harmonic summation (a simplified melody-salience front end, not full MELODIA). Harmonics can support a weak or
// missing fundamental. Their decaying weights make octave subharmonics less attractive than the actual note.
function harmonicStrength(
  { db, floor, spectra }: Observation,
  frame: number,
  bin: number,
  maximum: number,
) {
  let sum = 0;
  for (let harmonic = 1; harmonic <= 6; harmonic++) {
    const at = bin + BINS_PER_OCTAVE * Math.log2(harmonic);
    if (at >= spectra.detailBins - 1) break;
    const k = Math.floor(at),
      part = at - k;
    const value = db(frame, k) * (1 - part) + db(frame, k + 1) * part;
    if (value > floor)
      sum += 0.8 ** (harmonic - 1) * 10 ** ((value - maximum) / 20);
  }
  return sum > 0 ? 20 * Math.log10(sum) + maximum : -100;
}

function framePeaks(view: Observation, salience: Float32Array, i: number) {
  const { from, spectra, low, high, maxima, floor } = view;
  const frame = from + i;
  const peaks: Peak[] = [];
  salience.fill(-100);
  let strongest = -100;
  for (
    let bin = Math.max(0, low - 3);
    bin <= Math.min(spectra.detailBins - 1, high + 3);
    bin++
  ) {
    salience[bin] = harmonicStrength(view, frame, bin, maxima[i]!);
    if (bin >= low && bin <= high)
      strongest = Math.max(strongest, salience[bin]!);
  }
  const at = (bin: number) =>
    salience[Math.max(0, Math.min(salience.length - 1, bin))]!;
  for (let bin = low; bin <= high; bin++) {
    const value = at(bin);
    if (
      value <= floor ||
      value < strongest - 18 ||
      value < at(bin - 1) ||
      value <= at(bin + 1)
    )
      continue;
    // Broad noise/transients do not become a pitch just because they have a loudest bin.
    const prominence = value - (at(bin - 3) + at(bin + 3)) / 2;
    if (prominence < 1.5) continue;
    const left = at(bin - 1),
      right = at(bin + 1);
    const curvature = left - 2 * value + right;
    const shift =
      curvature < -1e-6
        ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curvature)))
        : 0;
    peaks.push({
      bin: bin + shift,
      score: (value - strongest) / 12,
      cost: 0,
      previous: -1,
    });
  }
  peaks.sort((a, b) => b.score - a.score);
  peaks.length = Math.min(8, peaks.length);
  return peaks;
}

function linkPeaks(peaks: Peak[], previous: Peak[]) {
  for (const peak of peaks) {
    peak.cost = peak.score;
    if (!previous.length) continue;
    let best = -Infinity;
    for (const [j, old] of previous.entries()) {
      const distance = Math.abs(peak.bin - old.bin);
      const cost = old.cost - 0.08 * Math.min(36, distance);
      if (cost > best) {
        best = cost;
        peak.previous = j;
      }
    }
    peak.cost += best;
  }
  if (peaks.length) {
    const best = Math.max(...peaks.map((p) => p.cost));
    for (const peak of peaks) peak.cost -= best;
  }
}

export function tracePitch(view: Observation, result: RhythmResult) {
  const { spectra, count } = view;
  const paths: Peak[][] = [];
  const salience = new Float32Array(spectra.detailBins);
  const trace = (end: number): void => {
    if (end < 0 || !paths[end]!.length) return;
    let at = paths[end]!.reduce(
      (best, peak, i, peaks) => (peak.cost > peaks[best]!.cost ? i : best),
      0,
    );
    for (let i = end; i >= 0 && at >= 0; i--) {
      const peak = paths[i]![at]!;
      result.pitch[i] = detailHz(peak.bin);
      at = peak.previous;
    }
  };
  for (let i = 0; i < count; i++) {
    const peaks = framePeaks(view, salience, i);
    const previous = paths[i - 1] ?? [];
    linkPeaks(peaks, previous);
    if (!peaks.length && previous.length) trace(i - 1);
    paths.push(peaks);
  }
  trace(count - 1);
  // Five-frame median removes isolated ridge/octave jumps without smoothing away note attacks.
  const rawPitch = result.pitch.slice();
  for (let i = 2; i < count - 2; i++)
    result.pitch[i] = median(Array.from(rawPitch.slice(i - 2, i + 3)));
}

export function trackChanges(
  { count, from, gapAt }: Observation,
  result: RhythmResult,
) {
  let acceptedBin: number | undefined;
  for (let i = 0; i < count - 4; i++) {
    if (!result.pitch[i]) {
      acceptedBin = undefined;
      continue;
    }
    const next = detailBinAt(result.pitch[i]!);
    // Relative hysteresis, rather than absolute semitone rounding: detuned vibrato can cross a semitone's
    // rounding boundary repeatedly without playing a new note. Require about 75 cents from the accepted pitch.
    if (
      acceptedBin !== undefined &&
      Math.abs(next - acceptedBin) < BINS_PER_OCTAVE / 16
    )
      continue;
    const stableFrames = Math.max(
      2,
      Math.min(8, Math.round(gapAt((from + i) / FPS) * FPS * 0.6)),
    );
    const future = Array.from(result.pitch.slice(i, i + stableFrames));
    const stable = future.every(
      (hz) => hz > 0 && Math.abs(detailBinAt(hz) - next) < 1,
    );
    if (!stable) continue;
    // A ridge can switch between existing harmonics, or bend continuously, without a new note.
    // Pitch changes need independent spectral-change evidence; they do not create timestamps by themselves.
    if (acceptedBin !== undefined)
      result.pitchChanges.push({
        time: (from + i) / FPS,
        hz: result.pitch[i]!,
      });
    acceptedBin = median(future.map(detailBinAt));
  }
}
