import type { GameSynth, SynthNote } from "./audio-director.js";
type EffectTone = readonly [
  frequency: number,
  endFrequency: number,
  duration: number,
  wave?: SynthNote["wave"],
  delay?: number,
  level?: number,
];

function effectPlayer(synth: GameSynth, defaultLevel: number) {
  return ([
    frequency,
    endFrequency,
    duration,
    wave = "square",
    delay = 0,
    level = defaultLevel,
  ]: EffectTone) =>
    synth.note("effects", {
      frequency,
      endFrequency,
      duration,
      wave,
      delay,
      level,
    });
}

const REPLAY_CUES = new Map<string, readonly EffectTone[]>([
  [
    "in",
    [
      [160, 1400, 0.42, "sawtooth"],
      [80, 700, 0.42, "triangle", 0, 0.12],
      [1760, 1760, 0.1, "square", 0.4, 0.14],
    ],
  ],
  [
    "impact",
    [
      [220, 40, 0.45, "triangle", 0, 0.3],
      [55, 30, 0.6, "sawtooth", 0, 0.18],
      [1200, 300, 0.08, "square", 0, 0.12],
    ],
  ],
  [
    "out",
    [
      [1200, 180, 0.3, "sawtooth"],
      [880, 880, 0.06, "square", 0.28, 0.14],
      [1320, 1320, 0.12, "square", 0.34, 0.16],
    ],
  ],
]);
const ROOM_CUES = new Map<string, readonly EffectTone[]>([
  [
    "gun-armed",
    [
      [620, 300, 0.035, "square", 0.32, 0.12],
      [1350, 850, 0.045, "square", 0.38, 0.16],
    ],
  ],
  [
    "gun-solid",
    [
      [1900, 800, 0.045, "square", 0, 0.075],
      [2700, 1800, 0.065, "triangle", 0.01, 0.05],
    ],
  ],
  ["gun-trail", [[1100, 220, 0.085, "sawtooth", 0, 0.1]]],
  [
    "gun-lethal",
    [
      [1700, 1100, 0.045, "square", 0, 0.13],
      [880, 1320, 0.12, "triangle", 0.035, 0.17],
    ],
  ],
  ["bombPlaced", [[260, 1050, 0.12]]],
  [
    "explosion",
    [
      [130, 28, 0.25, "sawtooth"],
      [68, 25, 0.3, "triangle"],
    ],
  ],
  ["playerEliminated", [[700, 90, 0.3]]],
  [
    "pickupCollected",
    [
      [660, 660, 0.08],
      [990, 990, 0.1, "square", 0.08],
      [1320, 1320, 0.13, "square", 0.16],
    ],
  ],
  [
    "roundEnded",
    [
      [523, 523, 0.12],
      [659, 659, 0.12, "square", 0.12],
      [784, 784, 0.22, "square", 0.24],
    ],
  ],
  [
    "matchEnded",
    [
      [784, 784, 0.2],
      [1047, 1047, 0.35, "triangle", 0.2],
    ],
  ],
]);
const REPLAY_LEVEL = 0.2;
const ROOM_LEVEL = 0.24;
const CANNON_TONES: readonly EffectTone[] = [
  [2400, 650, 0.035, "square", 0, 0.18],
  [260, 115, 0.105, "triangle", 0, 0.3],
  [780, 180, 0.075, "sawtooth", 0.008, 0.12],
  [1500, 480, 0.16, "sawtooth", 0.025, 0.045],
];
export function playReplayCue(synth: GameSynth, kind: "in" | "impact" | "out") {
  const note = effectPlayer(synth, REPLAY_LEVEL);
  REPLAY_CUES.get(kind)?.forEach(note);
}
function cannon(note: ReturnType<typeof effectPlayer>, identity: number) {
  // Stable cosmetic variation: re-delivery never changes the shot's voice.
  const pitch = 0.96 + ((identity * 7) % 9) * 0.01;
  for (const [frequency, end, ...envelope] of CANNON_TONES)
    note([frequency * pitch, end * pitch, ...envelope]);
}

export function playRoomCue(synth: GameSynth, type: string, identity: number) {
  const note = effectPlayer(synth, ROOM_LEVEL);
  if (type === "cannon") cannon(note, identity);
  else ROOM_CUES.get(type)?.forEach(note);
}
