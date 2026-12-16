import { partsMix, type Hear } from "./band.js";
const TICK_SECONDS = 0.03;
const TICK_HZ = 2200;
const FADE_SECONDS = 0.015;

function makeTick(audioContext: AudioContext) {
  const length = Math.round(audioContext.sampleRate * TICK_SECONDS);
  const tickBuffer = audioContext.createBuffer(
    1,
    length,
    audioContext.sampleRate,
  );
  const data = tickBuffer.getChannelData(0);
  for (let i = 0; i < length; i++)
    data[i] =
      Math.sin((2 * Math.PI * TICK_HZ * i) / audioContext.sampleRate) *
      Math.exp(-i / (length / 5)) *
      0.6;

  return tickBuffer;
}
/**
 * The playback graph: every song source goes in at `mixIn` and reaches the output untouched (`dryGain`) or as three
 * parts: below the band (`belowFilters`, 2 low-pass at its lower edge), the band (`bandFilters`, 2 high-pass and
 * 2 low-pass) and above it (`aboveFilters`, 2 high-pass at its upper edge).
 */
export function createMixer(
  context: AudioContext,
  { muted }: { muted: boolean },
) {
  const tickBuffer = makeTick(context);
  const audioOutput = context.createGain();
  audioOutput.gain.value = muted ? 0 : 1;
  audioOutput.connect(context.destination);
  const mixIn = context.createGain();
  const dryGain = context.createGain();
  const belowGain = context.createGain();
  const bandGain = context.createGain();
  const aboveGain = context.createGain();
  // For these filter types Web Audio takes Q in decibels; two stages make a Butterworth response.
  const stages = (types: BiquadFilterType[]) =>
    types.map((type, index) => {
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.Q.value = 20 * Math.log10(index % 2 === 0 ? 0.541 : 1.307);
      return filter;
    });
  const belowFilters = stages(["lowpass", "lowpass"]);
  const bandFilters = stages(["highpass", "highpass", "lowpass", "lowpass"]);
  const aboveFilters = stages(["highpass", "highpass"]);
  mixIn.connect(dryGain).connect(audioOutput);
  for (const [filters, gain] of [
    [belowFilters, belowGain],
    [bandFilters, bandGain],
    [aboveFilters, aboveGain],
  ] as const) {
    let node: AudioNode = mixIn;
    for (const filter of filters) node = node.connect(filter);
    node.connect(gain).connect(audioOutput);
  }
  /** Points the filters at the band and sets the mix; a short ramp, so dragging the box does not click. */

  function applyBand(
    band: { lowHz: number; highHz: number } | undefined,
    heard: Hear,
  ) {
    const now = context.currentTime;
    const mix = partsMix(Boolean(band), heard);
    dryGain.gain.setTargetAtTime(mix.dry, now, FADE_SECONDS);
    belowGain.gain.setTargetAtTime(mix.below, now, FADE_SECONDS);
    bandGain.gain.setTargetAtTime(mix.band, now, FADE_SECONDS);
    aboveGain.gain.setTargetAtTime(mix.above, now, FADE_SECONDS);
    if (!band) return;
    tuneFilters({ belowFilters, bandFilters, aboveFilters }, band, {
      now,
      sampleRate: context.sampleRate,
    });
  }

  return { tickBuffer, audioOutput, mixIn, applyBand };
}

function tuneFilters(
  {
    belowFilters,
    bandFilters,
    aboveFilters,
  }: {
    belowFilters: BiquadFilterNode[];
    bandFilters: BiquadFilterNode[];
    aboveFilters: BiquadFilterNode[];
  },
  band: { lowHz: number; highHz: number },
  { now, sampleRate }: { now: number; sampleRate: number },
) {
  const top = sampleRate * 0.45;
  const edge = (hz: number) => Math.max(10, Math.min(top, hz));
  const aim = (filter: BiquadFilterNode, hz: number) =>
    filter.frequency.setTargetAtTime(edge(hz), now, FADE_SECONDS);
  for (const filter of belowFilters) aim(filter, band.lowHz);
  for (const [index, filter] of bandFilters.entries())
    aim(filter, index < 2 ? band.lowHz : band.highHz);
  for (const filter of aboveFilters) aim(filter, band.highHz);
}
