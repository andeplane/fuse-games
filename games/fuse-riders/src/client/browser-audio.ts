import { MusicPlayer } from "fuse-ui/music";
import {
  MUSIC_TRACKS,
  type AudioChannel,
  type GameSynth,
  type SynthNote,
} from "./audio-director.js";
import type { MediaSessionPort } from "./radio-media-session.js";

export const DEFAULT_VOLUME: Record<AudioChannel, number> = {
  music: 0.22,
  effects: 0.45,
};
const MAX_EFFECT_VOICES = 32;
const GAIN_SMOOTHING_SECONDS = 0.015;
const ATTACK_SECONDS = 0.006;
const ENVELOPE_FLOOR = 0.0001;
const RELEASE_TAIL_SECONDS = 0.01;
export class WebAudioSynth implements GameSynth {
  private context?: AudioContext;
  private effects?: GainNode;
  private levels = { ...DEFAULT_VOLUME };
  private voices = new Set<OscillatorNode>();
  private readonly musicPlayer = MusicPlayer(MUSIC_TRACKS, {
    base: import.meta.env?.BASE_URL ?? "/",
    retryOnGesture: true,
    createMedia: () => {
      const element = new Audio();
      element.preload = "auto";
      element.className = "game-music";
      document.body.append(element);
      return element;
    },
    onEnded: () => this.trackEnded(),
    onPause: () => this.mediaPaused(),
    onPlay: () => this.mediaResumed(),
  });
  constructor(
    private readonly stateChanged: (running: boolean) => void,
    private readonly trackEnded: () => void,
    private readonly mediaPaused: () => void = () => {},
    private readonly mediaResumed: () => void = () => {},
  ) {
    this.musicPlayer.setVolume(DEFAULT_VOLUME.music);
  }
  async unlock(): Promise<boolean> {
    try {
      if (!this.context || this.context.state === "closed") {
        this.context = new AudioContext();
        this.effects = undefined;
        this.context.onstatechange = () =>
          this.stateChanged(this.context?.state === "running");
      }
      if (!this.effects) {
        this.effects = this.context.createGain();
        this.effects.connect(this.context.destination);
        this.gain("effects", this.levels.effects);
      }
      // Before the await as well as after: a gesture's activation does not survive one, and WebKit needs
      // play() inside the gesture task. Afterwards covers a context that had to resume first.
      this.startTrack();
      await this.context.resume();
      this.startTrack(); // A track the browser refused to autoplay gets another go on every gesture.
      return this.context.state === "running";
    } catch {
      return false;
    }
  }
  gain(channel: AudioChannel, value: number): void {
    this.levels[channel] = value;
    if (channel === "music") {
      this.musicPlayer.setVolume(value);
      return;
    }
    if (this.context && this.effects)
      this.effects.gain.setTargetAtTime(
        value,
        this.context.currentTime,
        GAIN_SMOOTHING_SECONDS,
      );
  }
  note(channel: AudioChannel, note: SynthNote): void {
    if (
      channel !== "effects" ||
      !this.context ||
      !this.effects ||
      this.context.state !== "running" ||
      this.voices.size >= MAX_EFFECT_VOICES
    )
      return;
    const context = this.context;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    const start = context.currentTime + (note.delay ?? 0);
    const end = start + note.duration;
    oscillator.type = note.wave;
    oscillator.frequency.setValueAtTime(note.frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(
      note.endFrequency ?? note.frequency,
      end,
    );
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(note.level, start + ATTACK_SECONDS);
    envelope.gain.exponentialRampToValueAtTime(ENVELOPE_FLOOR, end);
    oscillator.connect(envelope);
    envelope.connect(this.effects);
    this.voices.add(oscillator);
    oscillator.onended = () => {
      this.voices.delete(oscillator);
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(end + RELEASE_TAIL_SECONDS);
  }
  /** The common player streams music; this adapter retains Riders' radio/playlist and media-session UI. */
  music(path: string, offset: number): void {
    const song = MUSIC_TRACKS.find((song) => song.path === path);
    if (song) this.musicPlayer.play(song.id, offset);
  }
  pauseMusic(): void {
    this.musicPlayer.pause();
  }
  audible(): boolean {
    return this.musicPlayer.audible;
  }
  position(): number | undefined {
    return this.musicPlayer.position;
  }
  duration(): number | undefined {
    return this.musicPlayer.duration;
  }
  private startTrack(): void {
    this.musicPlayer.unlock();
  }
  private stopMusic(): void {
    this.musicPlayer.stop();
  }
  stop(): void {
    for (const voice of this.voices) {
      voice.stop();
    }
    this.voices.clear();
    this.stopMusic();
  }
}

/** The real `navigator.mediaSession`, or undefined where the browser has none. */
export function browserMediaSession(): MediaSessionPort | undefined {
  const session =
    typeof navigator === "undefined" ? undefined : navigator.mediaSession;
  if (!session || typeof MediaMetadata === "undefined") return undefined;
  return {
    setMetadata: (track) => {
      session.metadata = new MediaMetadata(track);
    },
    setPlaybackState: (state) => {
      session.playbackState = state;
    },
    // A browser that lacks an action throws on registration; an unknown one is simply not offered.
    setActionHandler: (action, handler) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        /* unsupported action */
      }
    },
    setPositionState: (position) => {
      try {
        session.setPositionState?.(position);
      } catch {
        /* a rejected state, e.g. a position past the duration */
      }
    },
  };
}
