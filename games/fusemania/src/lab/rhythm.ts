/** Experimental, untrained rhythm features from the lab's fine spectrum. Times remain unsnapped. */
import {
  BINS_PER_OCTAVE,
  detailBinAt,
  detailHz,
  FRAMES_PER_SECOND as FPS,
  type Spectra,
} from "./spectrum.js";
import { createTiming } from "../engine/timing.js";
import type { TimingData } from "../engine/simfile.js";
import { median, tracePitch, trackChanges } from "./pitch.js";

export interface RhythmRegion {
  start: number;
  end: number;
  lowHz: number;
  highHz: number;
}
export interface RhythmOptions extends RhythmRegion {
  layer?: "auto";
  mode: "melody" | "attacks";
  /** 0: strong changes only; 1: include quiet changes. */
  sensitivity: number;
  /** Closest candidate spacing in quarter-note beats; evaluated against the local tempo. */
  minGapBeats: number;
  timing: TimingData;
}
export interface RhythmEvent {
  time: number;
  hz: number;
  kind: "attack" | "pitch";
  /** Relative evidence, not a calibrated probability. */
  strength: number;
}
export interface RhythmResult {
  options: RhythmOptions;
  fromFrame: number;
  /** Hz per 10 ms frame; 0 means no confident pitched peak. */
  pitch: Float32Array;
  /** Positive spectral change in dB, before peak picking. */
  novelty: Float32Array;
  /** Pitch motion is a descriptor, never sufficient evidence for a new step. */
  pitchChanges: { time: number; hz: number }[];
  events: RhythmEvent[];
  layers?: {
    start: number;
    end: number;
    layer: "lead" | "bass";
    confidence: number;
  }[];
}

type Spectrum = Pick<Spectra, "frames" | "detail" | "detailBins">;

function invalidSpectrum(spectra: Spectrum) {
  return (
    !Number.isInteger(spectra.frames) ||
    spectra.frames < 1 ||
    !Number.isInteger(spectra.detailBins) ||
    spectra.detailBins < 1 ||
    spectra.detail.length !== spectra.frames * spectra.detailBins
  );
}

function invalidTiming({ timing }: RhythmOptions) {
  return (
    !timing ||
    !Number.isFinite(timing.offset) ||
    !Array.isArray(timing.bpms) ||
    !timing.bpms.length ||
    timing.bpms.some(
      ([beat, bpm]) =>
        !Number.isFinite(beat) || !Number.isFinite(bpm) || bpm <= 0,
    )
  );
}

function invalidBand(options: RhythmOptions) {
  return (
    ![
      options.start,
      options.end,
      options.lowHz,
      options.highHz,
      options.sensitivity,
      options.minGapBeats,
    ].every(Number.isFinite) ||
    (options.mode !== "melody" && options.mode !== "attacks") ||
    options.start < 0 ||
    options.end <= options.start ||
    options.lowHz <= 0 ||
    options.highHz <= options.lowHz
  );
}

function analysisWindow(spectra: Spectrum, options: RhythmOptions) {
  if (
    invalidSpectrum(spectra) ||
    invalidBand(options) ||
    options.sensitivity < 0 ||
    options.sensitivity > 1 ||
    options.minGapBeats < 1 / 32 ||
    options.minGapBeats > 2 ||
    invalidTiming(options)
  )
    throw new Error(
      "Choose a valid time span, frequency band and detection settings.",
    );
  const timing = createTiming(options.timing);
  const gapAt = (time: number) =>
    (options.minGapBeats * 60) / timing.bpmAt(timing.beatAt(time));

  const from = Math.max(
    0,
    Math.floor(timing.timeAt(timing.beatAt(options.start) - 4) * FPS) - 2,
  );
  const to = Math.min(
    spectra.frames,
    Math.ceil(timing.timeAt(timing.beatAt(options.end) + 4) * FPS) + 2,
  );
  const count = Math.max(0, to - from);
  const low = Math.max(0, Math.ceil(detailBinAt(options.lowHz)));
  const high = Math.min(
    spectra.detailBins - 1,
    Math.floor(detailBinAt(options.highHz)),
  );
  return { spectra, options, timing, gapAt, from, count, low, high };
}
type AnalysisWindow = ReturnType<typeof analysisWindow>;

function observe(window: AnalysisWindow) {
  const { spectra, from, count, low, high } = window;
  const db = (frame: number, bin: number): number => {
    const value =
      spectra.detail[
        Math.max(0, Math.min(spectra.frames - 1, frame)) * spectra.detailBins +
          Math.max(0, Math.min(spectra.detailBins - 1, bin))
      ]!;
    return Number.isFinite(value) ? value : -100;
  };
  const maxima = Array.from({ length: count }, (_, i) => {
    let peak = -100;
    for (let bin = low; bin <= high; bin++)
      peak = Math.max(peak, db(from + i, bin));
    return peak;
  });
  const sorted = [...maxima].sort((a, b) => a - b);
  const floor = Math.max(-85, sorted[Math.floor(count * 0.95)]! - 40);
  return { ...window, db, maxima, floor };
}
export type Observation = ReturnType<typeof observe>;

function nearHarmonic(bin: number, pitchBin: number) {
  if (pitchBin < 0) return false;
  const harmonic = Math.round(detailHz(bin) / detailHz(pitchBin));
  return (
    harmonic >= 1 &&
    harmonic <= 4 &&
    Math.abs(bin - pitchBin - BINS_PER_OCTAVE * Math.log2(harmonic)) <= 1.5
  );
}

function measureNovelty(
  { count, from, options, spectra, high, low, db, floor, maxima }: Observation,
  result: RhythmResult,
) {
  const bandEnergy = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const frame = from + i;
    const pitchBin = result.pitch[i]! > 0 ? detailBinAt(result.pitch[i]!) : -1;
    let sum = 0,
      weight = 0;
    const attackHigh =
      options.mode === "melody"
        ? Math.min(spectra.detailBins - 1, high + BINS_PER_OCTAVE * 2)
        : high;
    for (let bin = low; bin <= attackHigh; bin++) {
      const value = db(frame, bin);
      // All bins, before the changing harmonic mask: otherwise an equal-energy note change looks like a release.
      bandEnergy[i]! += 10 ** (value / 10) * detailHz(bin);
      if (i < 2) continue;
      if (value <= floor || value < maxima[i]! - 24) continue;
      if (options.mode === "melody" && !nearHarmonic(bin, pitchBin)) continue;
      // SuperFlux-style reference: small frequency movement (vibrato) is not a fresh attack.
      const reference = Math.max(
        db(frame - 2, bin - 1),
        db(frame - 2, bin),
        db(frame - 2, bin + 1),
      );
      const w = 10 ** ((value - maxima[i]!) / 20);
      sum += Math.max(0, value - reference) * w;
      weight += w;
    }
    result.novelty[i] = weight ? sum / weight : 0;
  }
  return bandEnergy;
}

function attackLocator({ from, count, options, spectra, db }: Observation) {
  const attackTime = (index: number, hz: number): number => {
    if (!hz || (options.mode !== "melody" && options.highHz > 500))
      return (from + index) / FPS;
    const pitchBin = detailBinAt(hz);
    const amplitude = (i: number): number => {
      let sum = 0;
      for (let h = 1; h <= 4; h++) {
        const bin = Math.round(pitchBin + BINS_PER_OCTAVE * Math.log2(h));
        if (bin < spectra.detailBins) sum += 10 ** (db(from + i, bin) / 20) / h;
      }
      return sum;
    };
    const first = Math.max(0, index - 8),
      last = Math.min(count - 1, index + 10);
    const envelope = Array.from({ length: last - first + 1 }, (_, j) =>
      amplitude(first + j),
    );
    const before = Math.min(...envelope.slice(0, index - first + 1));
    const peak = Math.max(...envelope.slice(index - first));
    if (peak - before < peak * 0.15) return (from + index) / FPS;
    // Log flux favours the very first tiny energy rise in a centred window, especially in bass bins. For a sharp
    // attack its half-amplitude crossing is closer to the actual boundary. This is a local heuristic, not phase
    // recovery; preserve the raw novelty curve for comparisons.
    const target = before + (peak - before) * 0.5;
    for (let j = Math.max(1, index - first - 2); j < envelope.length; j++) {
      if (envelope[j - 1]! < target && envelope[j]! >= target) {
        const fraction =
          (target - envelope[j - 1]!) / (envelope[j]! - envelope[j - 1]!);
        return (from + first + j - 1 + fraction) / FPS;
      }
    }
    return (from + index) / FPS;
  };
  return attackTime;
}

function thresholds(
  { from, count, options, timing }: Observation,
  result: RhythmResult,
) {
  const scaleByBeat = new Map<number, number>();
  const thresholdAt = (index: number): number => {
    const beat = timing.beatAt((from + index) / FPS),
      key = Math.floor(beat);
    let scale = scaleByBeat.get(key);
    if (scale === undefined) {
      const lo = Math.max(0, Math.floor(timing.timeAt(key - 4) * FPS) - from);
      const hi = Math.min(
        count,
        Math.ceil(timing.timeAt(key + 4) * FPS) - from,
      );
      const values = Array.from(result.novelty.slice(lo, hi)).sort(
        (a, b) => a - b,
      );
      scale = values[Math.floor(values.length * 0.9)] ?? 0;
      scaleByBeat.set(key, scale);
    }
    return Math.max(0.75, scale * (0.1 + (1 - options.sensitivity) * 0.6));
  };
  return thresholdAt;
}

function detectAttacks(
  view: Observation,
  result: RhythmResult,
  bandEnergy: Float64Array,
) {
  const { from, count, timing } = view;
  const candidates: RhythmEvent[] = [];
  const attackTime = attackLocator(view);
  const thresholdAt = thresholds(view, result);
  for (let i = 2; i < count - 2; i++) {
    const strength = result.novelty[i]!;
    const threshold = thresholdAt(i);
    const halfBeat = Math.max(
      2,
      Math.round((30 / timing.bpmAt(timing.beatAt((from + i) / FPS))) * FPS),
    );
    const background = median(
      Array.from(
        result.novelty.slice(
          Math.max(0, i - halfBeat),
          Math.min(count, i + halfBeat + 1),
        ),
      ),
    );
    if (
      // A note-off can spread energy into new bins while its total energy is falling.
      bandEnergy[i]! < bandEnergy[i - 2]! * 0.75 ||
      strength < background + threshold ||
      strength <= result.novelty[i - 1]! ||
      strength < result.novelty[i + 1]!
    )
      continue;
    candidates.push({
      time: attackTime(i, result.pitch[i]!),
      hz: result.pitch[i]!,
      kind: "attack",
      strength,
    });
  }
  return candidates;
}

function selectAttacks(
  { options, timing }: Observation,
  candidates: RhythmEvent[],
) {
  // Attacks explain pitch changes when they coincide. Keep the strongest event in each minimum-gap neighbourhood.
  candidates.sort(
    (a, b) =>
      b.strength +
        (b.kind === "attack" ? 1 : 0) -
        (a.strength + (a.kind === "attack" ? 1 : 0)) || a.time - b.time,
  );
  const kept: RhythmEvent[] = [];
  for (const event of candidates) {
    if (
      event.time < options.start ||
      event.time > options.end ||
      kept.some(
        (old) =>
          Math.abs(timing.beatAt(old.time) - timing.beatAt(event.time)) <
          options.minGapBeats,
      )
    )
      continue;
    kept.push(event);
  }
  return kept.sort((a, b) => a.time - b.time);
}

/**
 * Tracks a small set of competing fundamental-pitch salience ridges with continuity, then finds fresh attacks
 * and persistent semitone changes. A narrow user-selected band supplies the musical line to follow; this is not
 * instrument separation. In attacks mode the same vibrato-tolerant flux is measured over the entire chosen band.
 * Work is bounded by the selected frames × frequency bins; no audio, chart labels or model weights are modified.
 */
export function detectRhythm(
  spectra: Pick<Spectra, "frames" | "detail" | "detailBins">,
  options: RhythmOptions,
): RhythmResult {
  const window = analysisWindow(spectra, options);
  const { from, count, low, high } = window;
  const result: RhythmResult = {
    options: { ...options },
    fromFrame: from,
    pitch: new Float32Array(count),
    novelty: new Float32Array(count),
    pitchChanges: [],
    events: [],
  };
  if (!count || high < low) return result;
  const view = observe(window);
  tracePitch(view, result);
  const bandEnergy = measureNovelty(view, result);
  const candidates = detectAttacks(view, result, bandEnergy);
  trackChanges(view, result);
  result.events = selectAttacks(view, candidates);
  return result;
}
