import { SAMPLE_RATE, harmonicPart, spectrogram } from "./dsp.js";
import { beatSeconds, secondsBeat } from "./analysis.js";
import { chromaFrames, findMetre, pulsesPerBeat } from "./metre.js";
import {
  fitSegments,
  fitWarp,
  pulseAt,
  pulseFrequency,
  timeOfPulse,
} from "./tempo.js";
import { bandOnsets } from "./onsets.js";

/** The weighted median of `values`. */
function weightedMedian(
  values: readonly number[],
  weights: readonly number[],
): number {
  const order = values.map((_, index) => index);
  order.sort((a, b) => values[a]! - values[b]!);
  let total = 0;
  for (const weight of weights) total += weight;
  let seen = 0;
  for (const index of order) {
    seen += weights[index]!;
    if (seen >= total / 2) return values[index]!;
  }
  return 0;
}

/** What each slot of a beat is, from how much onset strength the song puts on each. */
function slotLevels(share: readonly number[]): string {
  const slots = share.length;
  if (slots === 4) return "QSES";
  let eighth = 1;
  for (let slot = 2; slot < slots; slot++)
    if (share[slot]! > share[eighth]!) eighth = slot;
  let out = "Q";
  for (let slot = 1; slot < slots; slot++)
    out +=
      slot === eighth ? "E" : share[slot]! >= 0.3 * share[eighth]! ? "S" : "X";
  return out;
}

export function trackPulse(x: Float32Array) {
  const duration = x.length / SAMPLE_RATE;
  const onsets = bandOnsets(x, 0.04);
  const tracked = onsets.filter((onset) => onset.strength >= 0.08);
  // Timing is read from the mid and high bands: an attack's click is there. The low band's envelope rises ten to
  // twenty milliseconds after it (and on a song with a busy sub-bass, at any time at all).
  const sharp = tracked.filter((onset) => onset.band !== 0);
  const warp = fitWarp(sharp, duration, pulseFrequency(sharp, duration));
  const pulses = tracked.map((onset) => pulseAt(warp, onset.time));
  const perBeat = pulsesPerBeat(
    sharp,
    sharp.map((onset) => pulseAt(warp, onset.time)),
    warp.f,
  );

  const { frames, data } = spectrogram(x);
  const harmonic = harmonicPart(data, frames, 15);
  const chroma = chromaFrames(harmonic, frames);
  const power = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) power[i + 1] = power[i]! + x[i]! * x[i]!;
  const loudness = (from: number, to: number): number => {
    const first = Math.max(
        0,
        Math.min(x.length, Math.round(from * SAMPLE_RATE)),
      ),
      last = Math.max(first, Math.min(x.length, Math.round(to * SAMPLE_RATE)));
    return last > first
      ? Math.sqrt((power[last]! - power[first]!) / (last - first))
      : 0;
  };
  const metre = findMetre({
    onsets: tracked,
    pulses,
    pulsesPerBeat: perBeat,
    timeOf: (pulse) => timeOfPulse(warp, pulse),
    duration,
    chroma,
    frames,
    loudness,
  });
  return {
    duration,
    onsets,
    sharp,
    warp,
    perBeat,
    harmonic,
    frames,
    chroma,
    loudness,
    metre,
  };
}

export type Signal = ReturnType<typeof trackPulse>;

function barAlignedTimes({ warp, metre, duration, perBeat }: Signal) {
  // Beat 0 is the first bar line at or after the start of the file.
  const barPulses = 4 * perBeat;
  let origin = metre.downbeatPulse;
  while (timeOfPulse(warp, origin - barPulses) >= 0.01) origin -= barPulses;
  while (timeOfPulse(warp, origin) < 0.01) origin += barPulses;
  const beatTimes: number[] = [];
  for (let beat = 0; ; beat++) {
    const time = timeOfPulse(warp, origin + beat * perBeat);
    beatTimes.push(time);
    if (time > duration && beat % 4 === 0) break;
  }
  return beatTimes;
}

function tempoSlope(
  list: readonly { time: number; weight: number; error: number }[],
) {
  let n = 0,
    st = 0,
    se = 0,
    stt = 0,
    ste = 0;
  for (const { error, weight, time } of list) {
    n += weight;
    st += weight * time;
    se += weight * error;
    stt += weight * time * time;
    ste += weight * time * error;
  }
  const slope = (n * ste - st * se) / Math.max(n * stt - st * st, 1e-9);
  return slope;
}

export function fitGrid(signal: Signal) {
  const { perBeat, sharp } = signal;
  const beatTimes = barAlignedTimes(signal);
  let bpms = fitSegments(beatTimes, 4, 0.005);
  let offset = -beatTimes[0]!;

  // The grid: straight songs get sixteenths; triplet songs get the pulses themselves.
  const slotsPerBeat =
    perBeat === 3 || perBeat === 6 || perBeat === 12
      ? perBeat === 3
        ? 3
        : 6
      : 4;
  const beats = beatTimes.length - 1;
  const slots = beats * slotsPerBeat;
  const timing = () => ({ offset, bpms });
  const slotOf = (time: number): { slot: number; error: number } => {
    const at = secondsBeat(timing(), time) * slotsPerBeat;
    const slot = Math.round(at);
    return {
      slot,
      error: time - beatSeconds(timing(), slot / slotsPerBeat),
    };
  };
  const reach = (slot: number): number =>
    Math.min(
      0.04,
      0.45 *
        (beatSeconds(timing(), (slot + 1) / slotsPerBeat) -
          beatSeconds(timing(), slot / slotsPerBeat)),
    );

  // Which slots of a beat the song uses.
  const shareOf = (): number[] => {
    const share = new Array<number>(slotsPerBeat).fill(0);
    for (const onset of sharp) {
      const { slot, error } = slotOf(onset.time);
      if (Math.abs(error) <= 0.02)
        share[((slot % slotsPerBeat) + slotsPerBeat) % slotsPerBeat]! +=
          onset.strength;
    }
    return share;
  };
  let levels = slotLevels(shareOf());

  // Settle the offset on the attacks: the weighted median distance of strong onsets from the slots in use.
  const strong = sharp.filter((onset) => onset.strength >= 0.3);
  const used = (slot: number): boolean =>
    levels[((slot % slotsPerBeat) + slotsPerBeat) % slotsPerBeat] !== "X";
  const errors = (): { error: number; weight: number; time: number }[] => {
    const out: { error: number; weight: number; time: number }[] = [];
    for (const onset of strong) {
      const { slot, error } = slotOf(onset.time);
      if (used(slot) && Math.abs(error) <= reach(slot))
        out.push({ error, weight: onset.strength, time: onset.time });
    }
    return out;
  };
  const settle = (): void => {
    for (let round = 0; round < 3; round++) {
      const list = errors();
      offset -= weightedMedian(
        list.map((item) => item.error),
        list.map((item) => item.weight),
      );
    }
  };
  settle();
  // And the tempo: if the attacks run steadily ahead of or behind the grid, every segment is that much off.
  for (let round = 0; round < 2; round++) {
    const list = errors();
    const slope = tempoSlope(list);
    if (!(Math.abs(slope) < 1e-3)) break;
    bpms = bpms.map(
      ([beat, bpm]) =>
        [beat, Math.round((bpm / (1 + slope)) * 1000) / 1000] as const,
    );
    settle();
  }
  levels = slotLevels(shareOf());
  return {
    errors,
    strong,
    used,
    slotOf,
    levels,
    beats,
    beatTimes,
    slots,
    timing,
    slotsPerBeat,
    reach,
    shareOf,
    offset,
    bpms,
  };
}

export type Grid = ReturnType<typeof fitGrid>;

export function gridQuality(
  { errors, strong, used, slotOf, levels, beats, beatTimes }: Grid,
  duration: number,
) {
  // How well the finished grid holds.
  const finalErrors = errors();
  let onGrid = 0,
    considered = 0,
    usedSlots = 0;
  for (const onset of strong) {
    const { slot, error } = slotOf(onset.time);
    considered++;
    if (used(slot) && Math.abs(error) <= 0.025) onGrid++;
  }
  for (const level of levels) if (level !== "X") usedSlots++;
  const meanBeat = (beatTimes[beats]! - beatTimes[0]!) / beats;
  const chance = Math.min(1, (usedSlots * 0.05) / meanBeat);
  let drift = 0;
  for (let start = 0; start + 12.5 < duration; start += 12.5) {
    const inside = finalErrors.filter(
      (item) => item.time >= start && item.time < start + 25,
    );
    if (inside.length >= 12)
      drift = Math.max(
        drift,
        Math.abs(
          weightedMedian(
            inside.map((item) => item.error),
            inside.map((item) => item.weight),
          ),
        ),
      );
  }
  return { onGrid, considered, chance, drift };
}
