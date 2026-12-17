import {
  audioOutput,
  playbackControls,
  type AudioOutput,
} from "./audio-output.js";
import type { SafeStorage } from "./safe-storage.js";
import type { TopBarSound } from "./top-bar.js";
import { clockedMusic } from "./song-clock.js";
import { gameEffects } from "./game-effects.js";
import { loopingMusic } from "./game-playlist.js";

/**
 * Shared sound for the arcade games: one master bus with a remembered mute and two volumes (music, effects),
 * procedural effects (`tone`, `noise`, `jingle`) that cost no files, lazily loaded looping music that never holds
 * up the game starting, ducking so a goal horn cuts through the song, and a start that waits for the first key or
 * touch because browsers only allow sound after one. Each game owns its own sounds and songs; this owns the rest.
 * A rhythm game also gets the audio clock (`clock`) and decoded songs started at an exact clock time (`loadSong`).
 *
 * Everything the browser provides arrives through `GameAudioDependencies`, so tests drive it with typed fakes.
 * A page opened with `?mute` (previews and tests, see AGENTS.md) never opens audio and never writes a choice down.
 */

/** The slice of an audio parameter this module drives. */
export interface ParamLike {
  value: number;
  setValueAtTime(value: number, at: number): unknown;
  linearRampToValueAtTime(value: number, at: number): unknown;
  exponentialRampToValueAtTime(value: number, at: number): unknown;
  cancelScheduledValues(at: number): unknown;
}
/** A node that can be wired to another; the browser's `AudioNode`s satisfy it. */
export interface NodeLike {
  connect(destination: NodeLike): unknown;
  disconnect(): unknown;
}
export interface GainLike extends NodeLike {
  gain: ParamLike;
}
export interface OscillatorLike extends NodeLike {
  type: OscillatorType;
  frequency: ParamLike;
  start(at: number): unknown;
  stop(at: number): unknown;
}
export interface FilterLike extends NodeLike {
  type: BiquadFilterType;
  frequency: ParamLike;
}
/** A node that moves a sound between the left and right speakers; `pan` runs from -1 (left) to 1 (right). */
export interface PannerLike extends NodeLike {
  pan: ParamLike;
}
export interface BufferLike {
  /** Seconds of audio. */
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}
export interface BufferSourceLike extends NodeLike {
  buffer: BufferLike | null;
  onended: ((event: Event) => unknown) | null;
  /** `at` on the context clock, `offset` seconds into the buffer. */
  start(at?: number, offset?: number): unknown;
  stop(at?: number): unknown;
}
/** The slice of `AudioContext` this module uses. */
export interface AudioLike {
  readonly state: AudioContextState;
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly destination: NodeLike;
  /** Seconds from the context's output to the speaker, where the browser reports it. */
  readonly outputLatency?: number;
  /** Seconds the context itself adds; the fallback where `outputLatency` is missing. */
  readonly baseLatency?: number;
  /**
   * The sample leaving the device and the page-clock time it does so (`AudioContext.getOutputTimestamp`), where the
   * browser has it.
   */
  getOutputTimestamp?(): { contextTime?: number; performanceTime?: number };
  decodeAudioData(data: ArrayBuffer): Promise<BufferLike>;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  createGain(): GainLike;
  createOscillator(): OscillatorLike;
  createBiquadFilter(): FilterLike;
  /** Missing in a few old browsers: a song is then never panned. */
  createStereoPanner?(): PannerLike;
  createBuffer(
    channels: number,
    length: number,
    sampleRate: number,
  ): BufferLike;
  createBufferSource(): BufferSourceLike;
  createMediaElementSource(element: MusicElement): NodeLike;
}
/** The slice of an `HTMLAudioElement` the music player drives. */
export type MusicElement = Pick<
  HTMLAudioElement,
  "src" | "loop" | "preload" | "onended" | "onerror" | "play" | "pause"
>;

export interface GameAudioDependencies {
  /** Opens the page's one audio context; `undefined` where the browser has none. */
  open(): AudioLike | undefined;
  /** A fresh element for a song (never created until music is wanted). */
  createElement(): MusicElement;
  later(run: () => void, ms: number): void;
  random(): number;
  storage: SafeStorage;
  /** The bytes of an audio file, for `loadSong`; rejects when it cannot be fetched. Without it no song loads. */
  fetchAudio?(url: string): Promise<ArrayBuffer>;
}

/** What the player has chosen, stored under `AUDIO_KEY` and shared by every game on this origin. */
export interface AudioPrefs {
  muted: boolean;
  /** 0 to 1. */
  music: number;
  /** 0 to 1. */
  effects: number;
}
export const AUDIO_KEY = "fuse-audio-v1";
export const DEFAULT_PREFS: AudioPrefs = {
  muted: false,
  music: 0.4,
  effects: 0.8,
};
const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

export function readPrefs(storage: SafeStorage): AudioPrefs {
  try {
    const saved: unknown = JSON.parse(storage.getItem(AUDIO_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return { ...DEFAULT_PREFS };
    const state = saved as Record<string, unknown>;
    const level = (key: "music" | "effects") =>
      typeof state[key] === "number" && Number.isFinite(state[key])
        ? clamp01(state[key])
        : DEFAULT_PREFS[key];
    return {
      muted: state.muted === true,
      music: level("music"),
      effects: level("effects"),
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export interface Song {
  id: string;
  title: string;
  /** Where the file is served from, relative to the site root, for example `music/fuse-volley/beach-bounce.mp3`. */
  path: string;
}
export interface ToneOptions {
  frequency: number;
  duration: number;
  type?: OscillatorType;
  volume?: number;
  /** The frequency at the end as a multiple of the start; 1 holds the pitch. */
  slide?: number;
  /** Seconds from now. */
  delay?: number;
}
export interface NoiseOptions {
  duration: number;
  volume?: number;
  /** Low-pass cutoff in Hz. */
  cutoff?: number;
  delay?: number;
}
export interface HumOptions {
  type?: OscillatorType;
  /** A second voice an octave under the first. */
  sub?: OscillatorType;
  /** Low-pass cutoff in Hz. */
  cutoff?: number;
}
/** A sound that lasts (an engine): on the effects bus, so the mute and the effects volume apply to it. */
export interface Hum {
  /** The pitch in Hz and the volume now; volume 0 is silence. Call it every frame: it glides. */
  set(frequency: number, volume: number): void;
}
export interface DuckOptions {
  /** How much of the music stays while ducked, 0 to 1. */
  keep?: number;
  /** Milliseconds held down before it swells back. */
  hold?: number;
}
/** The audio clock a rhythm game schedules against. */
export interface AudioClock {
  /** The audio clock in seconds (`AudioContext.currentTime`). */
  now(): number;
  /**
   * Seconds between a sample's scheduled time and the moment it is heard: `outputLatency`, else `baseLatency`,
   * else 0. A browser reports 0 for `outputLatency` until its context has run, so 0 counts as missing.
   */
  latency(): number;
  /**
   * `baseLatency` and `outputLatency` as the browser reports them, in seconds; undefined where it reports nothing
   * (or 0). For diagnostics: `latency()` is the one to schedule with.
   */
  latencies?(): { base: number | undefined; output: number | undefined };
  /**
   * The browser's own pairing of the two clocks: the audio-clock time (seconds) of the sample leaving the device
   * and the page-clock time (ms, `performance.now()`) it does so. Undefined where the browser has none, or
   * reports nothing yet (zeros before the context has run). Unlike `now()`, which moves in steps, the pair is
   * taken at one instant, so a mapping built on it needs no smoothing.
   */
  output?(): { contextTime: number; performanceTime: number } | undefined;
  /** Whether the clock is advancing (context running, page unlocked and visible). */
  readonly running: boolean;
}
/**
 * A decoded song on the music bus (so the mute, the music volume and ducking apply), played from the audio clock.
 * The looping music of `startMusic` stays paused while one plays.
 */
export interface ClockedSong {
  /** Seconds of audio. */
  readonly duration: number;
  /** From `play` until `stop` or the end of the song, the wait before a delayed start included. */
  readonly playing: boolean;
  /**
   * Plays so that song position `offset` (seconds) is scheduled at audio-clock time `at`. Replaces any earlier play
   * of this song. `at` in the past starts now from where the song would have got to; a negative `offset` waits
   * `-offset` seconds after `at` and starts from 0; an offset past the end plays nothing.
   */
  play(at: number, offset: number): void;
  stop(): void;
  /**
   * Shapes this song alone, for an effect a game puts on its music: `level` (0 to 1) scales how loud it is and `pan`
   * (-1 left to 1 right) moves it between the speakers. Both are eased over `SHAPE_EASE` seconds so a frame-by-frame
   * caller makes no clicks. Only loudness changes, per ear: nothing is delayed, so the song stays on the clock. The
   * shape lasts until `stop` or the end of the song; `shape(1, 0)` is the song as it is.
   */
  shape(level: number, pan: number): void;
}
export { SHAPE_EASE, SONG_CACHE } from "./song-clock.js";

export interface GameAudio {
  readonly prefs: Readonly<AudioPrefs>;
  /** True for `?mute` pages: nothing opens, nothing is stored, controls are disabled. */
  readonly forcedMute: boolean;
  /** Whether sound can come out right now. */
  readonly audible: boolean;
  /** The browser lets a page make sound only after a key or a touch: call this from one. Cheap to repeat. */
  unlock(): void;
  setMuted(muted: boolean): void;
  toggleMuted(): void;
  setVolume(which: "music" | "effects", level: number): void;
  tone(options: ToneOptions): void;
  noise(options: NoiseOptions): void;
  /** A sustained voice; nothing is made until it is first heard. It falls silent while the tab is hidden. */
  hum(options?: HumOptions): Hum;
  /** `notes` in Hz, one every `gap` ms. */
  jingle(
    notes: readonly number[],
    gap: number,
    options?: { type?: OscillatorType; volume?: number; duration?: number },
  ): void;
  /** Pulls the music down for a moment so an effect cuts through. */
  duck(options?: DuckOptions): void;
  /** Songs load only once the player is unlocked and music is audible, so game start never waits for them. */
  setSongs(songs: readonly Song[], baseUrl: string): void;
  readonly nowPlaying: Song | undefined;
  startMusic(): void;
  stopMusic(): void;
  nextSong(): void;
  /** The audio clock, or undefined when there is none (a `?mute` page, no Web Audio). Opens the context if needed. */
  clock(): AudioClock | undefined;
  /**
   * The page's one audio context, for a diagnostic that wires its own nodes to it (a microphone analyser reading
   * the same clock the songs are scheduled on). Undefined where there is none. Nothing a game plays goes this way.
   */
  context?(): AudioLike | undefined;
  /**
   * Fetches and decodes a song for clocked playback; undefined when muted by `?mute`, when it cannot be fetched or
   * decoded. Decoded songs are cached by URL (the latest `SONG_CACHE`), so asking again returns the same song.
   */
  loadSong(url: string): Promise<ClockedSong | undefined>;
  /** Hear changes to the mute and the volumes (the controls and tests). Returns how to stop listening. */
  onChange(listener: () => void): () => void;
  /** Quiet while the tab is hidden, back when it returns. */
  setHidden(hidden: boolean): void;
}

function duckMusic(
  deps: GameAudioDependencies,
  bus: AudioOutput,
): GameAudio["duck"] {
  let duckToken = 0;
  return ({ keep = 0.35, hold = 450 } = {}) => {
    const context = bus.context();
    const { duckBus, audible } = bus;
    if (!context || !duckBus || !audible()) return;
    const token = ++duckToken,
      at = context.currentTime;
    duckBus.gain.cancelScheduledValues(at);
    duckBus.gain.setValueAtTime(duckBus.gain.value, at);
    duckBus.gain.linearRampToValueAtTime(clamp01(keep), at + 0.04);
    deps.later(() => {
      if (token !== duckToken || !context || !duckBus) return;
      const back = context.currentTime;
      duckBus.gain.cancelScheduledValues(back);
      duckBus.gain.setValueAtTime(clamp01(keep), back);
      duckBus.gain.linearRampToValueAtTime(1, back + 0.6);
    }, hold);
  };
}
function soundSettings(
  deps: GameAudioDependencies,
  bus: AudioOutput,
  forcedMute: boolean,
  syncMusic: () => void,
) {
  const { applyLevels, prefs } = bus;
  const listeners = new Set<() => void>();
  const changed = () => {
    applyLevels();
    for (const listener of [...listeners]) listener();
  };
  const save = () => {
    if (forcedMute) return;
    try {
      deps.storage.setItem(AUDIO_KEY, JSON.stringify(prefs));
    } catch {
      // A store that refuses writes only costs the remembered choice.
    }
  };
  const controls: Pick<GameAudio, "setMuted" | "setVolume" | "onChange"> = {
    setMuted(muted) {
      if (forcedMute || prefs.muted === muted) return;
      prefs.muted = muted;
      save();
      changed();
      syncMusic();
    },
    setVolume(which, level) {
      if (forcedMute) return;
      prefs[which] = clamp01(level);
      // Moving a slider is a choice to hear it.
      if (prefs.muted && prefs[which] > 0) prefs.muted = false;
      save();
      changed();
      syncMusic();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  return controls;
}
export function createGameAudio(
  deps: GameAudioDependencies,
  options: { forceMute?: boolean } = {},
): GameAudio {
  const forcedMute = options.forceMute === true;
  const prefs = forcedMute ? { ...DEFAULT_PREFS } : readPrefs(deps.storage);
  const bus = audioOutput(deps, prefs, forcedMute);
  /** The clocked songs playing now; the looping music waits for them. */
  const clocked = new Set<ClockedSong>();
  const music = loopingMusic(deps, {
    prefs,
    clocked,
    ensure: bus.ensure,
    audible: bus.audible,
    get musicBus() {
      return bus.musicBus;
    },
    get duckBus() {
      return bus.duckBus;
    },
  });
  const { unlock, setHidden } = playbackControls(bus, music, forcedMute);
  const { clock, loadSong } = clockedMusic({
    deps,
    ensure: bus.ensure,
    active: bus.active,
    clocked,
    syncMusic: music.syncMusic,
    get duckBus() {
      return bus.duckBus;
    },
  });
  const { setMuted, setVolume, onChange } = soundSettings(
    deps,
    bus,
    forcedMute,
    music.syncMusic,
  );
  const self: GameAudio = {
    prefs,
    forcedMute,
    get audible() {
      return bus.audible();
    },
    unlock,
    setMuted,
    toggleMuted() {
      self.setMuted(!prefs.muted);
    },
    setVolume,
    ...gameEffects(deps, bus),
    jingle(
      notes,
      gap,
      { type = "square", volume = 0.06, duration = 0.18 } = {},
    ) {
      notes.forEach((frequency, i) =>
        deps.later(
          () => self.tone({ frequency, duration, type, volume }),
          i * gap,
        ),
      );
    },
    duck: duckMusic(deps, bus),
    setSongs: music.controls.setSongs,
    get nowPlaying() {
      return music.controls.nowPlaying;
    },
    startMusic: music.controls.startMusic,
    stopMusic: music.controls.stopMusic,
    nextSong: music.controls.nextSong,
    clock,
    context: bus.ensure,
    loadSong,
    onChange,
    setHidden,
  };
  return self;
}

/** The browser's audio, an element per song, real timers and `Math.random`. */
export function browserAudioDependencies(
  storage: SafeStorage,
): GameAudioDependencies {
  return {
    // "interactive" is the browser's default: the lowest output latency it can give. Named because a rhythm
    // game's timing depends on it.
    open: () =>
      typeof AudioContext === "undefined"
        ? undefined
        : new AudioContext({ latencyHint: "interactive" }),
    createElement: () => {
      const audio = new Audio();
      audio.crossOrigin = "anonymous";
      return audio;
    },
    later: (run, ms) => void setTimeout(run, ms),
    random: () => Math.random(),
    storage,
    fetchAudio: async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`audio ${response.status}`);
      return response.arrayBuffer();
    },
  };
}

/**
 * Starts sound from the first key, touch or pad press, and follows the tab hiding. Returns how to take the
 * listeners off again.
 */
export function bindAudioInput(
  audio: GameAudio,
  target: Document,
  win: Window,
): () => void {
  const unlock = () => audio.unlock();
  const visibility = () => audio.setHidden(target.hidden);
  const key = (event: KeyboardEvent) => {
    unlock();
    if (
      event.code === "KeyM" &&
      !event.repeat &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !(
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement
      )
    )
      audio.toggleMuted();
  };
  target.addEventListener("keydown", key);
  target.addEventListener("pointerdown", unlock, { passive: true });
  target.addEventListener("touchend", unlock, { passive: true });
  // Some browsers only count the release of a press as the gesture that allows sound.
  target.addEventListener("click", unlock, { passive: true });
  target.addEventListener("visibilitychange", visibility);
  win.addEventListener("gamepadconnected", unlock);
  return () => {
    target.removeEventListener("keydown", key);
    target.removeEventListener("pointerdown", unlock);
    target.removeEventListener("touchend", unlock);
    target.removeEventListener("click", unlock);
    target.removeEventListener("visibilitychange", visibility);
    win.removeEventListener("gamepadconnected", unlock);
  };
}

/**
 * A small sound button: tap to mute or unmute, with the two volumes in a panel beside it. It belongs in a header
 * next to the portal button; `M` toggles the mute from a keyboard. The same element works on the TV and on phones.
 */
export function createAudioControl(
  doc: Document,
  audio: GameAudio,
  options: { music?: boolean } = {},
) {
  const element = doc.createElement("div"),
    button = doc.createElement("button"),
    panel = doc.createElement("div"),
    more = doc.createElement("button");
  element.className = "fui-audio";
  button.type = more.type = "button";
  button.className = "fui-audio-toggle";
  more.className = "fui-audio-more";
  more.textContent = "⋯";
  more.setAttribute("aria-label", "Sound settings");
  more.setAttribute("aria-expanded", "false");
  panel.className = "fui-audio-panel";
  panel.hidden = true;
  const slider = (which: "music" | "effects", label: string) => {
    const row = doc.createElement("label"),
      input = doc.createElement("input");
    input.type = "range";
    input.min = "0";
    input.max = "100";
    input.value = String(Math.round(audio.prefs[which] * 100));
    input.disabled = audio.forcedMute;
    input.oninput = () => audio.setVolume(which, Number(input.value) / 100);
    row.append(`${label} `, input);
    return { row, input, which };
  };
  const sliders = [
    ...(options.music === false ? [] : [slider("music", "Music")]),
    slider("effects", "Effects"),
  ];
  panel.append(...sliders.map((entry) => entry.row));
  element.append(button, more, panel);
  const render = () => {
    const off = audio.forcedMute || audio.prefs.muted;
    button.textContent = off ? "🔇" : "🔊";
    button.setAttribute("aria-pressed", String(off));
    button.setAttribute(
      "aria-label",
      audio.forcedMute
        ? "Sound off for this preview"
        : off
          ? "Turn sound on"
          : "Turn sound off",
    );
    button.title = audio.forcedMute ? "Muted by ?mute" : "Sound (M)";
    button.disabled = audio.forcedMute;
    more.disabled = audio.forcedMute;
    for (const entry of sliders)
      entry.input.value = String(Math.round(audio.prefs[entry.which] * 100));
  };
  button.onclick = () => audio.toggleMuted();
  more.onclick = () => {
    panel.hidden = !panel.hidden;
    more.setAttribute("aria-expanded", String(!panel.hidden));
  };
  const stop = audio.onChange(render);
  render();
  return {
    element,
    sound: {
      enabled: () => !audio.prefs.muted,
      setEnabled: (enabled) => audio.setMuted(!enabled),
      forcedMute: audio.forcedMute,
      onChange: (changed) => audio.onChange(changed),
    } satisfies TopBarSound,
    destroy() {
      stop();
      button.onclick = more.onclick = null;
      for (const entry of sliders) entry.input.oninput = null;
    },
  };
}
