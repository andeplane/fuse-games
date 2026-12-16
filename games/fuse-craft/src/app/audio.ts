import type { World } from "../engine/types.js";
import { createCueTracker, type SoundCue } from "./audio-events.js";
export {
  createCueTracker,
  ALARM_TICKS,
  UI_CUES,
  EVENT_CUES,
  type CueEvent,
  type SoundCue,
} from "./audio-events.js";
import type { PresentationPreferences } from "./contracts.js";
/** Stereo position (-1 left to 1 right) and loudness (0..1) of a sound. */
export interface Spatial {
  pan: number;
  gain: number;
}
/** Places a board cell relative to the camera; omitted, cues play centred. */
export type Locate = (cell: number) => Spatial;

export interface PresentationAudio {
  configure(preferences: PresentationPreferences): void;
  unlock(): void;
  play(cue: SoundCue, spatial?: Spatial): void;
  present(world: Readonly<World>, localPlayerId: string, locate?: Locate): void;
  dispose(): void;
}
/**
 * Where a point sounds from, given the board area the camera shows: panned
 * by its horizontal offset and quieter the further it lies off screen.
 */
export function spatialize(
  view: { x: number; y: number; width: number; height: number },
  point: { x: number; y: number },
): Spatial {
  if (!(view.width > 0 && view.height > 0)) return { pan: 0, gain: 1 };
  const dx = (point.x - (view.x + view.width / 2)) / (view.width / 2);
  const dy = (point.y - (view.y + view.height / 2)) / (view.height / 2);
  const distance = Math.max(Math.abs(dx), Math.abs(dy));
  const gain = distance <= 1 ? 1 : Math.max(0.15, 1 / (1 + (distance - 1) * 2));
  return { pan: Math.max(-0.85, Math.min(0.85, dx * 0.6)), gain };
}

interface Envelope {
  /** Start, in seconds after the cue begins. */
  at?: number;
  /** Seconds from start to silence. */
  dur: number;
  /** Peak level, before volume and position. */
  gain: number;
  /** Seconds to reach the peak. */
  attack?: number;
}
interface Filter {
  type: BiquadFilterType;
  from: number;
  to?: number;
  q?: number;
}
export type Layer =
  | ({
      kind: "tone";
      wave: OscillatorType;
      from: number;
      to?: number;
      filter?: Filter;
    } & Envelope)
  | ({ kind: "noise"; filter: Filter } & Envelope);

const tone = (
  wave: OscillatorType,
  from: number,
  to: number | undefined,
  envelope: Envelope,
  filter?: Filter,
): Layer => ({ kind: "tone", wave, from, to, filter, ...envelope });
const noise = (filter: Filter, envelope: Envelope): Layer => ({
  kind: "noise",
  filter,
  ...envelope,
});
const arpeggio = (
  wave: OscillatorType,
  notes: number[],
  step: number,
  envelope: Envelope,
): Layer[] =>
  notes.map((n, i) =>
    tone(wave, n, undefined, {
      ...envelope,
      at: (envelope.at ?? 0) + i * step,
    }),
  );

// Note frequencies (Hz) used by the musical cues.
const C4 = 261.63,
  D4 = 293.66,
  Eb4 = 311.13,
  G4 = 392,
  B4 = 493.88,
  Bb4 = 466.16,
  C5 = 523.25,
  D5 = 587.33,
  E5 = 659.25,
  G5 = 783.99,
  C6 = 1046.5;

type Recipe = Layer[] | ((random: () => number) => Layer[]);
const vary = (random: () => number, spread: number) =>
  1 + (random() * 2 - 1) * spread;

// Fixed recipes are built once. The few timbre variations keep their original draw order.
const RECIPES: Record<SoundCue, Recipe> = {
  select: [
    tone("sine", 1150, 820, { dur: 0.05, gain: 0.3, attack: 0.002 }),
    noise({ type: "highpass", from: 3500 }, { dur: 0.015, gain: 0.1 }),
  ],
  panel: arpeggio("triangle", [620, 930], 0.05, { dur: 0.08, gain: 0.25 }),
  back: arpeggio("triangle", [930, 620], 0.045, { dur: 0.08, gain: 0.22 }),
  toggle: [
    tone("triangle", 880, undefined, { dur: 0.04, gain: 0.22 }),
    tone("sine", 1320, undefined, { at: 0.035, dur: 0.07, gain: 0.18 }),
  ],
  cancel: [
    tone("sine", 520, 230, { dur: 0.15, gain: 0.35 }),
    noise({ type: "lowpass", from: 900 }, { dur: 0.05, gain: 0.12 }),
  ],
  invalid: [0, 0.12].map((at) =>
    tone(
      "square",
      150,
      undefined,
      { at, dur: 0.1, gain: 0.2 },
      { type: "lowpass", from: 900 },
    ),
  ),
  matchStart: [
    tone("sine", 55, 110, { dur: 1.3, gain: 0.45, attack: 0.35 }),
    // Two heartbeats, then the network wakes.
    tone("sine", 72, 44, { at: 0.5, dur: 0.14, gain: 0.7 }),
    tone("sine", 72, 44, { at: 0.72, dur: 0.16, gain: 0.6 }),
    ...arpeggio("triangle", [G4, D5], 0.12, {
      at: 0.95,
      dur: 0.45,
      gain: 0.14,
      attack: 0.02,
    }),
    noise(
      { type: "bandpass", from: 300, to: 2400, q: 2 },
      { dur: 1, gain: 0.08, attack: 0.6 },
    ),
  ],
  place(random) {
    return [
      tone("sine", 260 * vary(random, 0.05), 540, { dur: 0.12, gain: 0.45 }),
      noise({ type: "bandpass", from: 1200, q: 2 }, { dur: 0.06, gain: 0.15 }),
      tone("sine", 780, undefined, { at: 0.06, dur: 0.12, gain: 0.12 }),
    ];
  },
  dispatch: [
    noise(
      { type: "bandpass", from: 450, to: 2400, q: 3 },
      { dur: 0.3, gain: 0.3, attack: 0.09 },
    ),
    tone("sine", 330, 660, { dur: 0.22, gain: 0.08, attack: 0.05 }),
  ],
  build(random) {
    return [
      ...arpeggio(
        "sine",
        [G4, C5, E5].map((f) => f * vary(random, 0.01)),
        0.04,
        { dur: 0.6, gain: 0.18, attack: 0.02 },
      ),
      tone("triangle", C6, undefined, { at: 0.1, dur: 0.3, gain: 0.06 }),
      noise({ type: "highpass", from: 6000 }, { dur: 0.22, gain: 0.04 }),
    ];
  },
  stall: [
    tone("triangle", 440, 330, { dur: 0.15, gain: 0.22 }),
    tone("triangle", 330, 247, { at: 0.14, dur: 0.22, gain: 0.22 }),
  ],
  researchStart: arpeggio("triangle", [440, 554, 659], 0.05, {
    dur: 0.12,
    gain: 0.16,
  }),
  research: [
    ...arpeggio("sine", [C5, E5, G5, C6], 0.07, { dur: 0.32, gain: 0.22 }),
    tone("sine", C6 * 2, undefined, { at: 0.28, dur: 0.55, gain: 0.07 }),
    noise({ type: "highpass", from: 7000 }, { at: 0.2, dur: 0.4, gain: 0.04 }),
  ],
  zap(random) {
    const pitch = vary(random, 0.12);
    return [
      tone(
        "sawtooth",
        2200 * pitch,
        260 * pitch,
        { dur: 0.08, gain: 0.13 },
        { type: "lowpass", from: 4500, to: 700 },
      ),
      noise({ type: "highpass", from: 2500 }, { dur: 0.03, gain: 0.08 }),
    ];
  },
  artillery(random) {
    return [
      tone("sine", 115 * vary(random, 0.08), 36, { dur: 0.38, gain: 0.75 }),
      noise(
        { type: "lowpass", from: 1400, to: 140 },
        { dur: 0.32, gain: 0.45 },
      ),
      noise({ type: "bandpass", from: 2600, q: 1 }, { dur: 0.025, gain: 0.2 }),
    ];
  },
  spore(random) {
    return [
      ...[0, 0.045, 0.09].map((at) => {
        const f = 420 + random() * 480;
        return tone("sine", f, f * 1.6, { at, dur: 0.06, gain: 0.16 });
      }),
      noise({ type: "bandpass", from: 900, q: 6 }, { dur: 0.13, gain: 0.12 }),
    ];
  },
  attack(random) {
    return [
      tone("triangle", 240 * vary(random, 0.1), 90, { dur: 0.1, gain: 0.25 }),
    ];
  },
  // Two close tones beat against each other: a shimmering membrane.
  shield: [
    tone("sine", 1400, 1250, { dur: 0.26, gain: 0.12 }),
    tone("sine", 1407, 1258, { dur: 0.26, gain: 0.12 }),
    noise({ type: "bandpass", from: 3000, q: 8 }, { dur: 0.15, gain: 0.07 }),
  ],
  alarm: [880, 660, 880, 660].map((f, i) =>
    tone(
      "square",
      f,
      undefined,
      { at: i * 0.14, dur: 0.11, gain: 0.14 },
      { type: "lowpass", from: 2400 },
    ),
  ),
  destroy(random) {
    return [
      noise(
        { type: "lowpass", from: 4000 * vary(random, 0.15), to: 180 },
        { dur: 0.5, gain: 0.5, attack: 0.003 },
      ),
      tone("sine", 90, 32, { dur: 0.45, gain: 0.5 }),
      noise({ type: "bandpass", from: 1800, q: 1 }, { dur: 0.05, gain: 0.22 }),
    ];
  },
  lost: [
    noise(
      { type: "lowpass", from: 3200, to: 160 },
      { dur: 0.55, gain: 0.5, attack: 0.003 },
    ),
    tone("sine", 85, 30, { dur: 0.5, gain: 0.5 }),
    tone("triangle", 330, 220, { at: 0.1, dur: 0.42, gain: 0.16 }),
  ],
  eliminated: [
    noise(
      { type: "lowpass", from: 2600, to: 70 },
      { dur: 1.7, gain: 0.75, attack: 0.01 },
    ),
    tone("sine", 70, 22, { dur: 1.5, gain: 0.75 }),
    tone(
      "sawtooth",
      220,
      40,
      { dur: 1.3, gain: 0.18 },
      { type: "lowpass", from: 700 },
    ),
    noise(
      { type: "lowpass", from: 1600, to: 90 },
      { at: 0.28, dur: 0.9, gain: 0.45 },
    ),
  ],
  powerupSpawn: arpeggio("sine", [1568, 2093, 2637], 0.05, {
    dur: 0.28,
    gain: 0.09,
  }),
  powerup: [
    ...arpeggio("triangle", [C5, E5, G5, C6], 0.06, {
      dur: 0.2,
      gain: 0.24,
    }),
    tone("sine", C6 * 2, undefined, { at: 0.25, dur: 0.45, gain: 0.08 }),
  ],
  powerupRival: arpeggio("triangle", [Bb4, G4, Eb4], 0.08, {
    dur: 0.18,
    gain: 0.16,
  }),
  dominating: [
    tone(
      "sawtooth",
      220,
      440,
      { dur: 1, gain: 0.12, attack: 0.45 },
      { type: "lowpass", from: 400, to: 2200 },
    ),
    tone("sine", 440, 880, { dur: 1, gain: 0.12, attack: 0.45 }),
  ],
  threat: [
    ...[0, 0.3, 0.6].map((at) =>
      tone(
        "square",
        220,
        200,
        { at, dur: 0.2, gain: 0.18 },
        { type: "lowpass", from: 700 },
      ),
    ),
    tone("sine", 55, undefined, { dur: 1.1, gain: 0.3, attack: 0.1 }),
  ],
  dominanceBroken: [
    tone("sine", G4, C5, { dur: 0.42, gain: 0.18 }),
    tone("sine", B4, E5, { dur: 0.42, gain: 0.18 }),
  ],
  victory: [
    ...arpeggio("triangle", [C5, E5, G5, C6], 0.12, {
      dur: 0.3,
      gain: 0.26,
    }),
    ...[C5, E5, G5, C6].map((f) =>
      tone("sine", f, undefined, {
        at: 0.5,
        dur: 1.5,
        gain: 0.14,
        attack: 0.05,
      }),
    ),
    noise({ type: "highpass", from: 6000 }, { at: 0.5, dur: 1, gain: 0.04 }),
  ],
  defeat: [
    ...arpeggio("triangle", [G4, Eb4, C4], 0.25, {
      dur: 0.42,
      gain: 0.26,
    }),
    tone(
      "sawtooth",
      65,
      55,
      { at: 0.75, dur: 1.5, gain: 0.22, attack: 0.1 },
      { type: "lowpass", from: 320 },
    ),
  ],
  draw: [
    tone("triangle", G4, undefined, { dur: 0.3, gain: 0.22 }),
    tone("triangle", G4, undefined, { at: 0.35, dur: 0.3, gain: 0.22 }),
    tone("sine", G4, undefined, { at: 0.7, dur: 0.9, gain: 0.14 }),
    tone("sine", D5, undefined, { at: 0.7, dur: 0.9, gain: 0.12 }),
  ],
};

function layersFor(cue: SoundCue, random: () => number): Layer[] {
  const recipe = RECIPES[cue];
  return typeof recipe === "function" ? recipe(random) : recipe;
}

/** The synthesis recipe for one cue. A caller may modify its private copy. */
export function cueRecipe(cue: SoundCue, random: () => number): Layer[] {
  return structuredClone(layersFor(cue, random));
}

/** Seconds a cue must rest before it plays again; rapid fire thins out. */
const COOLDOWN: Partial<Record<SoundCue, number>> = {
  select: 0.03,
  zap: 0.06,
  attack: 0.08,
  spore: 0.1,
  artillery: 0.12,
  shield: 0.2,
  destroy: 0.07,
  lost: 0.1,
  dispatch: 0.15,
  build: 0.1,
  stall: 0.3,
  powerupSpawn: 0.2,
};
const DEFAULT_COOLDOWN = 0.04;
/** Most sources sounding at once; further layers are dropped. */
const MAX_VOICES = 48;
/** Cues a busy battle must never crowd out get this much extra room. */
const PRIORITY: ReadonlySet<SoundCue> = new Set<SoundCue>([
  "victory",
  "defeat",
  "draw",
  "eliminated",
  "alarm",
  "matchStart",
]);
const PRIORITY_VOICES = 24;

type NoiseSource = (audio: AudioContext) => AudioBuffer;
interface Voice {
  audio: AudioContext;
  noise: NoiseSource;
  bus: GainNode;
  release(): void;
  voices: Set<() => void>;
}
function scheduleVoice(
  { audio, noise, bus, release, voices }: Voice,
  layer: Layer,
  now: number,
) {
  const start = now + (layer.at ?? 0);
  const end = start + layer.dur;
  let source: AudioScheduledSourceNode;
  if (layer.kind === "tone") {
    const oscillator = audio.createOscillator();
    oscillator.type = layer.wave;
    oscillator.frequency.setValueAtTime(layer.from, start);
    if (layer.to !== undefined)
      oscillator.frequency.exponentialRampToValueAtTime(layer.to, end);
    source = oscillator;
  } else {
    const buffer = audio.createBufferSource();
    buffer.buffer = noise(audio);
    buffer.loop = true;
    source = buffer;
  }
  const nodes: AudioNode[] = [source];
  if (layer.filter) {
    const filter = audio.createBiquadFilter();
    filter.type = layer.filter.type;
    filter.Q.value = layer.filter.q ?? 0.7;
    filter.frequency.setValueAtTime(layer.filter.from, start);
    if (layer.filter.to !== undefined)
      filter.frequency.exponentialRampToValueAtTime(layer.filter.to, end);
    nodes.push(filter);
  }
  const envelope = audio.createGain();
  const attack = Math.min(layer.attack ?? 0.006, layer.dur / 2);
  envelope.gain.setValueAtTime(0, start);
  envelope.gain.linearRampToValueAtTime(layer.gain, start + attack);
  envelope.gain.exponentialRampToValueAtTime(0.0001, end);
  nodes.push(envelope);
  for (let i = 1; i < nodes.length; i++) nodes[i - 1]!.connect(nodes[i]!);
  envelope.connect(bus);
  const stop = () => {
    source.onended = null;
    try {
      source.stop();
    } catch {
      /* Not started or already stopped. */
    }
    for (const node of nodes) node.disconnect();
    voices.delete(stop);
    release();
  };
  voices.add(stop);
  source.onended = stop;
  source.start(start);
  source.stop(end + 0.03);
}
function mix(
  audio: AudioContext,
  spatial: Spatial,
  output: (audio: AudioContext) => GainNode,
) {
  const bus = audio.createGain();
  bus.gain.value = Math.max(0, Math.min(1, spatial.gain));
  const panner =
    typeof audio.createStereoPanner === "function"
      ? audio.createStereoPanner()
      : null;
  if (panner) {
    panner.pan.value = Math.max(-1, Math.min(1, spatial.pan));
    bus.connect(panner).connect(output(audio));
  } else bus.connect(output(audio));
  let live = 0;
  const release = () => {
    if (--live > 0) return;
    bus.disconnect();
    panner?.disconnect();
  };

  const play = (
    voice: Omit<Voice, "bus" | "release" | "audio">,
    layer: Layer,
    now: number,
  ) => {
    live++;
    scheduleVoice({ audio, bus, release, ...voice }, layer, now);
  };
  function finish() {
    if (!live) {
      bus.disconnect();
      panner?.disconnect();
    }
  }
  return { play, finish };
}
function nearest(cells: number[], locate?: Locate) {
  // The nearest of a tick's events decides where the cue sounds from.
  return locate
    ? cells
        .map(locate)
        .reduce<Spatial | undefined>(
          (best, s) => (!best || s.gain > best.gain ? s : best),
          undefined,
        )
    : undefined;
}
function audioResources(random: () => number, volume: () => number) {
  let master: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  const output = (audio: AudioContext) => {
    if (!master) {
      // A compressor keeps a big fight loud without clipping.
      const compressor = audio.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.ratio.value = 6;
      master = audio.createGain();
      master.connect(compressor).connect(audio.destination);
    }
    master.gain.value = volume() * 0.6;
    return master;
  };
  const noise = (audio: AudioContext) => {
    if (!noiseBuffer) {
      noiseBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
    }
    return noiseBuffer;
  };

  return {
    output,
    noise,
    setVolume(level: number) {
      if (master) master.gain.value = level * 0.6;
    },
    dispose() {
      master = null;
      noiseBuffer = null;
    },
  };
}
/** Limit concurrent voices and apply cue cooldowns on the audio clock. */
function cueMixer(
  {
    output,
    noise,
  }: Pick<ReturnType<typeof audioResources>, "output" | "noise">,
  random: () => number,
  activeContext: () => AudioContext | null,
) {
  const voices = new Set<() => void>();
  const lastPlayed = new Map<SoundCue, number>();
  const silence = () => {
    for (const stop of voices) stop();
  };
  const play = (cue: SoundCue, spatial: Spatial = { pan: 0, gain: 1 }) => {
    const limit = MAX_VOICES + (PRIORITY.has(cue) ? PRIORITY_VOICES : 0);
    const audio = activeContext();
    if (!audio || voices.size >= limit) return;
    const now = audio.currentTime;
    if (
      now - (lastPlayed.get(cue) ?? -Infinity) <
      (COOLDOWN[cue] ?? DEFAULT_COOLDOWN)
    )
      return;
    lastPlayed.set(cue, now);

    const mixer = mix(audio, spatial, output);
    for (const layer of layersFor(cue, random)) {
      if (voices.size >= limit) break;

      mixer.play({ noise, voices }, layer, now);
    }
    mixer.finish();
  };
  return { play, silence };
}

/** Audio is presentation only; its clock never drives game simulation. */
export function createBrowserAudio(
  forceMute: boolean,
  random: () => number = Math.random,
): PresentationAudio {
  let context: AudioContext | null = null;
  let settings: PresentationPreferences = {
    mute: true,
    volume: 0.5,
    reducedMotion: false,
    edgeScroll: true,
  };
  let disposed = false;
  const track = createCueTracker();

  const {
    output,
    noise,
    setVolume,
    dispose: disposeResources,
  } = audioResources(random, () => settings.volume);
  const { play, silence } = cueMixer({ output, noise }, random, () => {
    if (
      !context ||
      context.state !== "running" ||
      settings.mute ||
      settings.volume <= 0 ||
      forceMute ||
      disposed
    )
      return null;
    return context;
  });
  return {
    configure(preferences) {
      settings = preferences;
      setVolume(settings.volume);
      if (settings.mute || settings.volume <= 0) {
        silence();
        if (context?.state === "running")
          void context.suspend().catch(() => {});
      }
    },
    unlock() {
      if (
        disposed ||
        forceMute ||
        settings.mute ||
        typeof AudioContext === "undefined"
      )
        return;
      context ??= new AudioContext();
      // Resume even while "running": a suspend from a mute an instant ago may
      // still be pending, and resume() is queued after it.
      void context.resume().catch(() => {});
    },
    play,
    present(world, local, locate) {
      for (const { cue, cells } of track(world, local)) {
        play(cue, nearest(cells, locate));
      }
    },
    dispose() {
      disposed = true;
      silence();
      if (context) void context.close().catch(() => {});
      context = null;
      disposeResources();
    },
  };
}
