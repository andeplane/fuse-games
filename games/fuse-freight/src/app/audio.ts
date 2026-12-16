import { createSoundBoard } from "./sound-board.js";
import { SOUNDTRACK, TEMPO, EFFECTS, midi } from "./soundtrack.js";
import type { FxKind } from "../engine/view.js";
import type { Store } from "fuse-ui/room-session";

/**
 * Fuse Freight's sound: effects and a little chiptune soundtrack, all synthesised here, so there are no audio files
 * and nothing to license. Music and effects follow the preference every Fuse page shares (`fuse-riders-audio`: mute
 * and volume for each channel), start only after the first tap or key the browser allows, and a page opened with
 * `?mute` makes no sound and stores nothing.
 */
export const AUDIO_KEY = "fuse-riders-audio";
export const DEFAULT_VOLUME = { music: 0.22, effects: 0.45 };
export type Channel = "music" | "effects";
export interface AudioPrefs {
  muted: Record<Channel, boolean>;
  volume: Record<Channel, number>;
}
const CHANNELS: readonly Channel[] = ["music", "effects"];

/** `?mute` (any value but `0` or `false`) silences this load only, without touching the stored choice. */
export function mutedByQuery(search: string): boolean {
  const value = new URLSearchParams(search).get("mute");
  return value !== null && value !== "0" && value !== "false";
}

const volumeOf = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : fallback;

function stored(store: Store): Record<string, unknown> | undefined {
  try {
    const raw: unknown = JSON.parse(store.getItem(AUDIO_KEY) ?? "null");
    return raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/** The stored choice, or the first-visit default: music off on a phone or tablet (as in Fuse Riders), effects on. */
export function loadPrefs(
  store: Store,
  musicOffByDefault: boolean,
): AudioPrefs {
  const prefs: AudioPrefs = {
    muted: { music: musicOffByDefault, effects: false },
    volume: { ...DEFAULT_VOLUME },
  };
  const raw = stored(store);
  if (!raw) return prefs;
  const { muted, volume } = raw;
  for (const channel of CHANNELS) {
    if (muted && typeof muted === "object")
      prefs.muted[channel] =
        (muted as Record<string, unknown>)[channel] === true;
    if (volume && typeof volume === "object")
      prefs.volume[channel] = volumeOf(
        (volume as Record<string, unknown>)[channel],
        DEFAULT_VOLUME[channel],
      );
  }
  return prefs;
}

/** Writes the mute and volume choice back, keeping whatever else another Fuse page keeps under the same key. */
export function savePrefs(store: Store, prefs: AudioPrefs): void {
  store.setItem(
    AUDIO_KEY,
    JSON.stringify({
      ...stored(store),
      muted: { ...prefs.muted },
      volume: { ...prefs.volume },
    }),
  );
}

export type Cue =
  FxKind | "count" | "go" | "whistle" | "win" | "final" | "full";
/** How busy the soundtrack is: the menus, a round, its last stretch, or silence. */
export type Mood = "off" | "menu" | "round" | "final";

export interface AudioDependencies {
  open(): AudioContext | undefined;
  later(run: () => void, ms: number): void;
  every(run: () => void, ms: number): () => void;
  /** For the noise buffer only. */
  random(): number;
}
const browser: AudioDependencies = {
  open: () =>
    typeof AudioContext === "undefined" ? undefined : new AudioContext(),
  later: (run, ms) => void setTimeout(run, ms),
  every: (run, ms) => {
    const id = setInterval(run, ms);
    return () => clearInterval(id);
  },
  random: Math.random,
};

export interface GameAudio {
  /** A gesture happened: open or wake the audio, and start the music if it is due. */
  resume(): void;
  play(cue: Cue): void;
  mood(next: Mood): void;
  setMuted(channel: Channel, muted: boolean): void;
  readonly prefs: AudioPrefs;
  /** The query muted this page: nothing plays and nothing may be stored. */
  readonly silenced: boolean;
  /** The browser lets this page make sound now (it has had its gesture). */
  running(): boolean;
}

function resumeAudio(audio: AudioContext | undefined, clock: () => void) {
  if (!audio) return;
  if (audio.state !== "running") void audio.resume().then(clock, () => {});
  else clock();
}

export function createAudio(
  silenced: boolean,
  prefs: AudioPrefs,
  deps: AudioDependencies = browser,
): GameAudio {
  let stopClock: (() => void) | undefined,
    mood: Mood = "off",
    step = 0,
    nextAt = 0;
  const board = createSoundBoard(silenced, prefs, deps, () => step);
  const { open, live, levels, playLayers } = board;
  /** One sixteenth of the soundtrack at `at`. */
  const beat = (at: number, index: number) => {
    if (mood === "off") return;
    const track = SOUNDTRACK[mood];
    playLayers(board.musicBus, at, track[index % track.length]!);
  };
  const schedule = () => {
    const audio = live();
    if (!audio || mood === "off" || prefs.muted.music) return;
    if (nextAt < audio.currentTime) nextAt = audio.currentTime + 0.05;
    const sixteenth = 60 / TEMPO[mood] / 4;
    while (nextAt < audio.currentTime + 0.14) {
      beat(nextAt, step++);
      nextAt += sixteenth;
    }
  };
  const clock = () => {
    const due = mood !== "off" && !prefs.muted.music && !!live();
    if (due && !stopClock) stopClock = deps.every(schedule, 25);
    if (!due && stopClock) {
      stopClock();
      stopClock = undefined;
    }
  };

  return {
    prefs,
    silenced,
    running: () => !!live(),
    resume() {
      resumeAudio(open(), clock);
    },
    mood(next) {
      if (next === mood) return;
      mood = next;
      clock();
    },
    setMuted(channel, muted) {
      prefs.muted[channel] = muted;
      levels();
      clock();
    },
    play(cue) {
      const audio = live();
      if (!audio || prefs.muted.effects) return;
      const at = audio.currentTime;
      playCue(cue, at, board, deps);
    },
  };
}

function playCue(
  cue: Cue,
  at: number,
  board: ReturnType<typeof createSoundBoard>,
  deps: AudioDependencies,
) {
  const { live, effectsBus: fx, playLayers, whistle, tone } = board;
  switch (cue) {
    case "go":
      whistle(at, 0.6);
      break;
    case "whistle":
      whistle(at, 1.1);
      break;
    case "win":
      [72, 76, 79, 84, 79, 84].forEach((note, i) =>
        deps.later(
          () =>
            tone(fx, live()?.currentTime ?? at, {
              kind: "tone",
              frequency: midi(note),
              duration: 0.2,
              type: "square",
              volume: 0.1,
            }),
          i * 110,
        ),
      );
      break;
    default:
      if (Object.hasOwn(EFFECTS, cue)) playLayers(fx, at, EFFECTS[cue]);
  }
}
