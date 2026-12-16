import type { AudioDependencies, AudioPrefs } from "./audio.js";
import type { Layer } from "./soundtrack.js";

function createNoiseBuffer(context: AudioContext, deps: AudioDependencies) {
  const length = context.sampleRate;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = deps.random() * 2 - 1;
  return buffer;
}

/** Own the two output buses and the shared noise buffer for this page's audio context. */
export function createSoundBoard(
  silenced: boolean,
  prefs: AudioPrefs,
  deps: AudioDependencies,
  readStep: () => number,
) {
  let context: AudioContext | undefined,
    musicBus: GainNode | undefined,
    effectsBus: GainNode | undefined,
    noiseBuffer: AudioBuffer | undefined,
    unavailable = false;
  const open = () => {
    if (silenced || unavailable) return undefined;
    if (!context) {
      // A browser that refuses an audio context is asked once, not on every key press.
      try {
        context = deps.open();
      } catch {
        context = undefined;
      }
      if (!context) {
        unavailable = true;
        return undefined;
      }
      musicBus = context.createGain();
      effectsBus = context.createGain();
      musicBus.connect(context.destination);
      effectsBus.connect(context.destination);
      levels();
      noiseBuffer = createNoiseBuffer(context, deps);
    }
    return context;
  };
  const levels = () => {
    if (musicBus)
      musicBus.gain.value = prefs.muted.music ? 0 : prefs.volume.music * 1.1;
    if (effectsBus)
      effectsBus.gain.value = prefs.muted.effects
        ? 0
        : prefs.volume.effects * 1.2;
  };
  const live = () =>
    context && context.state === "running" ? context : undefined;

  const layers = makeLayers({
    live,
    readStep,
    noiseBuffer: () => noiseBuffer,
    effectsBus: () => effectsBus,
  });
  return {
    open,
    live,
    levels,
    ...layers,
    get effectsBus() {
      return effectsBus;
    },
    get musicBus() {
      return musicBus;
    },
  };
}

interface Voices {
  live(): AudioContext | undefined;
  readStep(): number;
  noiseBuffer(): AudioBuffer | undefined;
  effectsBus(): GainNode | undefined;
}

function makeLayers(voices: Voices) {
  const { live } = voices;
  const tone = (
    bus: GainNode | undefined,
    at: number,
    {
      frequency,
      duration,
      type,
      volume,
      slide = 1,
    }: Extract<Layer, { kind: "tone" }>,
  ) => {
    const audio = live();
    if (!audio || !bus) return;
    const osc = audio.createOscillator(),
      gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, at);
    if (slide !== 1)
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(30, frequency * slide),
        at + duration,
      );
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(gain).connect(bus);
    osc.start(at);
    osc.stop(at + duration + 0.03);
  };

  const noise = noiseSource(voices);
  const playLayers = (
    bus: GainNode | undefined,
    at: number,
    layers: readonly Layer[],
  ) => {
    for (const layer of layers) {
      const start = layer.offset === undefined ? at : at + layer.offset;
      if (layer.kind === "tone") tone(bus, start, layer);
      else noise(bus, start, layer);
    }
  };
  const whistle = (at: number, length: number) => {
    const effectsBus = voices.effectsBus();
    // A steam whistle: a bright chord bent up into pitch, over a hiss.
    for (const [f, v] of [
      [587, 0.09],
      [740, 0.07],
      [880, 0.05],
    ] as const) {
      const audio = live();
      if (!audio || !effectsBus) return;
      const osc = audio.createOscillator(),
        gain = audio.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f * 0.94, at);
      osc.frequency.linearRampToValueAtTime(f, at + 0.08);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(v, at + 0.05);
      gain.gain.setValueAtTime(v, at + length - 0.1);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
      const filter = audio.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 2400;
      osc.connect(filter).connect(gain).connect(effectsBus);
      osc.start(at);
      osc.stop(at + length + 0.05);
    }
    noise(effectsBus, at, {
      kind: "noise",
      duration: length,
      volume: 0.08,
      type: "bandpass",
      frequency: 3200,
      q: 0.8,
    });
  };

  return { playLayers, tone, whistle };
}

function noiseSource(voices: Voices) {
  const { live, readStep } = voices;
  return (
    bus: GainNode | undefined,
    at: number,
    {
      duration,
      volume,
      type,
      frequency,
      q = 1,
    }: Extract<Layer, { kind: "noise" }>,
  ) => {
    const audio = live();
    const noiseBuffer = voices.noiseBuffer();
    if (!audio || !bus || !noiseBuffer) return;
    const source = audio.createBufferSource(),
      filter = audio.createBiquadFilter(),
      gain = audio.createGain();
    source.buffer = noiseBuffer;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    source.connect(filter).connect(gain).connect(bus);
    source.start(at, (readStep() * 0.137) % 0.5);
    source.stop(at + duration + 0.02);
  };
}
