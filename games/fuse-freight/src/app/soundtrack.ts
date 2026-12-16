import type { Mood, Cue } from "./audio.js";
export const midi = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

/** Four bars, C – Am – F – G: the bass's root for each, and the tune in eighths (null rests). */
const ROOTS = [48, 45, 41, 43];
const TUNE: readonly (readonly (number | null)[])[] = [
  [76, 79, 84, 79, 76, 74, 72, null],
  [69, 72, 76, 72, 69, 71, 72, null],
  [65, 69, 72, 77, 76, 74, 72, 69],
  [67, 71, 74, 79, 77, 76, 74, null],
];
const ANSWER: readonly (readonly (number | null)[])[] = [
  [72, null, 76, 79, 81, 79, 76, null],
  [72, null, 69, 72, 76, 74, 72, null],
  [69, 72, 77, 81, 79, 77, 76, 74],
  [74, 79, 83, 86, 84, 83, 79, null],
];
export const TEMPO: Record<Exclude<Mood, "off">, number> = {
  menu: 108,
  round: 128,
  final: 146,
};

export type Layer =
  | {
      kind: "tone";
      frequency: number;
      duration: number;
      type: OscillatorType;
      volume: number;
      slide?: number;
      offset?: number;
    }
  | {
      kind: "noise";
      frequency: number;
      duration: number;
      type: BiquadFilterType;
      volume: number;
      q?: number;
      offset?: number;
    };

const CHUG_ACCENTS = [1, 0.3, 0.55, 0.3];
const BAR_STEPS = 16;
const THEME_STEPS = BAR_STEPS * ROOTS.length;
const SONG_STEPS = 2 * THEME_STEPS;

interface Beat {
  bar: number;
  sixteenth: number;
  busy: boolean;
  index: number;
}
function addMelody(
  layers: Layer[],
  { bar, sixteenth, busy, index }: Beat,
): void {
  const root = ROOTS[bar]!;
  const bass = sixteenth % 4 === 0 ? root : root + 7;
  layers.push({
    kind: "tone",
    frequency: midi(bass - 12),
    duration: 0.2,
    type: "triangle",
    volume: 0.34,
  });
  // The answer comes in every other repeat in a round.
  const tune = busy && index >= THEME_STEPS ? ANSWER : TUNE;
  const note = tune[bar]![sixteenth / 2];
  if (note !== null && note !== undefined)
    layers.push({
      kind: "tone",
      frequency: midi(note),
      duration: 0.16,
      type: busy ? "square" : "triangle",
      volume: busy ? 0.07 : 0.1,
    });
}
function compileBeat(
  mood: Exclude<Mood, "off">,
  index: number,
): readonly Layer[] {
  const bar = Math.floor(index / BAR_STEPS) % ROOTS.length;
  const sixteenth = index % BAR_STEPS;
  const busy = mood !== "menu";
  const accent = CHUG_ACCENTS[sixteenth % CHUG_ACCENTS.length]!;
  // Steam accents mark the rail joints.
  const layers: Layer[] = [
    {
      kind: "noise",
      duration: 0.05,
      volume: (busy ? 0.18 : 0.1) * accent,
      type: "bandpass",
      frequency: 2200,
      q: 1.2,
    },
  ];
  if (sixteenth % 8 === 0)
    layers.push({
      kind: "tone",
      frequency: 120,
      duration: 0.22,
      type: "sine",
      volume: busy ? 0.5 : 0.3,
      slide: 0.35,
    });
  if (busy && sixteenth % 8 === 4)
    layers.push({
      kind: "noise",
      duration: 0.12,
      volume: 0.16,
      type: "highpass",
      frequency: 2400,
    });
  if (mood === "final" && sixteenth % 2 === 1)
    layers.push({
      kind: "noise",
      duration: 0.03,
      volume: 0.08,
      type: "highpass",
      frequency: 7000,
    });
  if (sixteenth % 2 === 0) {
    addMelody(layers, { bar, sixteenth, busy, index });
  }
  if (mood === "final" && sixteenth === 0)
    layers.push(
      {
        kind: "tone",
        frequency: 880,
        duration: 0.18,
        type: "sine",
        volume: 0.08,
      },
      {
        kind: "tone",
        frequency: 1109,
        duration: 0.18,
        type: "sine",
        volume: 0.06,
      },
    );
  return layers;
}

export const SOUNDTRACK = {
  menu: Array.from({ length: THEME_STEPS }, (_, index) =>
    compileBeat("menu", index),
  ),
  round: Array.from({ length: SONG_STEPS }, (_, index) =>
    compileBeat("round", index),
  ),
  final: Array.from({ length: SONG_STEPS }, (_, index) =>
    compileBeat("final", index),
  ),
};

export const EFFECTS: Record<
  Exclude<Cue, "go" | "whistle" | "win">,
  readonly Layer[]
> = {
  collect: [
    {
      kind: "tone",
      frequency: 784,
      duration: 0.08,
      type: "triangle",
      volume: 0.28,
    },
    {
      kind: "tone",
      frequency: 1175,
      duration: 0.12,
      type: "triangle",
      volume: 0.24,
      offset: 0.06,
    },
  ],
  // The coupling snaps with a metal clank and a spark of hiss.
  cut: [
    {
      kind: "tone",
      frequency: 330,
      duration: 0.18,
      type: "square",
      volume: 0.16,
      slide: 0.45,
    },
    {
      kind: "tone",
      frequency: 1560,
      duration: 0.09,
      type: "square",
      volume: 0.08,
      slide: 0.7,
    },
    {
      kind: "noise",
      duration: 0.22,
      volume: 0.35,
      type: "bandpass",
      frequency: 2600,
      q: 2,
    },
  ],
  deliver: [
    ...[72, 76, 79, 84].map((note, i) => ({
      kind: "tone" as const,
      frequency: midi(note),
      duration: 0.3,
      type: "square" as const,
      volume: 0.1,
      offset: i * 0.07,
    })),
    {
      kind: "tone",
      frequency: midi(96),
      duration: 0.5,
      type: "sine",
      volume: 0.14,
      offset: 0.3,
    },
    {
      kind: "noise",
      duration: 0.12,
      volume: 0.12,
      type: "highpass",
      frequency: 6000,
      offset: 0.28,
    },
  ],
  bump: [
    {
      kind: "tone",
      frequency: 150,
      duration: 0.16,
      type: "sine",
      volume: 0.4,
      slide: 0.5,
    },
    {
      kind: "noise",
      duration: 0.1,
      volume: 0.2,
      type: "lowpass",
      frequency: 900,
    },
    {
      kind: "tone",
      frequency: 620,
      duration: 0.06,
      type: "square",
      volume: 0.05,
    },
  ],
  wall: [
    {
      kind: "tone",
      frequency: 110,
      duration: 0.12,
      type: "sine",
      volume: 0.28,
      slide: 0.6,
    },
    {
      kind: "noise",
      duration: 0.08,
      volume: 0.12,
      type: "lowpass",
      frequency: 700,
    },
  ],
  spawn: [
    {
      kind: "tone",
      frequency: 523,
      duration: 0.05,
      type: "triangle",
      volume: 0.06,
    },
  ],
  scrap: [
    {
      kind: "noise",
      duration: 0.3,
      volume: 0.2,
      type: "bandpass",
      frequency: 1200,
      q: 3,
    },
  ],
  full: [
    {
      kind: "tone",
      frequency: 392,
      duration: 0.1,
      type: "square",
      volume: 0.08,
    },
    {
      kind: "tone",
      frequency: 392,
      duration: 0.1,
      type: "square",
      volume: 0.08,
      offset: 0.1,
    },
  ],
  count: [
    {
      kind: "tone",
      frequency: 660,
      duration: 0.12,
      type: "square",
      volume: 0.1,
    },
  ],
  final: [
    {
      kind: "tone",
      frequency: 1318,
      duration: 0.5,
      type: "sine",
      volume: 0.18,
    },
    {
      kind: "tone",
      frequency: 1318,
      duration: 0.5,
      type: "sine",
      volume: 0.14,
      offset: 0.25,
    },
  ],
};
