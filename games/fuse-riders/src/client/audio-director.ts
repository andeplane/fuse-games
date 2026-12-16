import type { ServerMessage } from "../shared/protocol.js";
import { RoomAudioCues } from "./room-audio-cues.js";
import { playReplayCue, playRoomCue } from "./audio-cues.js";
import { defaultRadio, type RadioState } from "./radio.js";
import { RadioPlayback } from "./radio-playback.js";

export const AUDIO_CHANNELS = ["music", "effects"] as const;
export { MUSIC_TRACKS } from "./radio.js";
export type AudioChannel = (typeof AUDIO_CHANNELS)[number];
/** `position` is the periodic save of where this tab is; `all` also writes the listener's choices. */
export type RadioSave = "position" | "all";
export type RadioChoices = Pick<
  RadioState,
  "loopSong" | "loopPlaylist" | "source" | "playlist"
>;
export interface SynthNote {
  frequency: number;
  endFrequency?: number;
  duration: number;
  delay?: number;
  wave: "square" | "triangle" | "sawtooth";
  level: number;
}
export interface GameSynth {
  unlock(): Promise<boolean>;
  note(channel: AudioChannel, note: SynthNote): void;
  /** Plays a recorded track from `offset` seconds on the music channel, replacing or seeking any current track. */
  music(path: string, offset: number): void;
  /** Pauses the current track where it is and disarms it, so nothing but a later `music` call plays it again. */
  pauseMusic(): void;
  /** Seconds into the loaded track, or undefined before one has loaded. */
  position(): number | undefined;
  /** Length of the loaded track in seconds, if known. */
  duration(): number | undefined;
  /** The media element is really producing the radio's track now: playing, not paused by anyone, volume above zero. */
  audible(): boolean;
  gain(channel: AudioChannel, value: number): void;
  stop(): void;
}
/**
 * Effects follow authoritative match messages. Music follows Fuse Riders Radio: the saved track resumes
 * from its saved position, and only a listener's action or a finished track changes it — rounds, matches,
 * reconnects and hidden tabs never do.
 */
export class AudioDirector extends RadioPlayback {
  private unlocked = false;
  private readonly cues = new RoomAudioCues((type, identity) =>
    this.cue(type, identity),
  );
  private silenced = false;
  private settings = {
    music: { muted: false, volume: 0.22 },
    effects: { muted: false, volume: 0.45 },
  };
  constructor(
    synth: GameSynth,
    radio: RadioState = defaultRadio(),
    persist: (state: Readonly<RadioState>, kind: RadioSave) => void = () => {},
  ) {
    super(synth, radio, persist);
    for (const channel of AUDIO_CHANNELS) this.applyGain(channel);
  }
  async unlock(confirm = false): Promise<boolean> {
    // Once audio has been unlocked it stays unlocked: iOS cannot resume the effects context from a lock-screen action,
    // and that failure must not stop the music element, which plays without it.
    const ok = await this.synth.unlock();
    this.unlocked ||= ok;
    if (ok && confirm)
      this.synth.note("effects", {
        frequency: 660,
        endFrequency: 990,
        duration: 0.16,
        wave: "triangle",
        level: 0.24,
      });
    return ok;
  }
  isMuted(channel: AudioChannel): boolean {
    return this.settings[channel].muted;
  }
  /**
   * A hidden tab keeps its music — alt-tabbing away must not restart the track — but drops effect cues,
   * because a room the viewer cannot see goes on launching and exploding without them.
   */
  setEffectsSilenced(value: boolean): void {
    this.silenced = value;
  }
  setMuted(channel: AudioChannel, muted: boolean): void {
    this.settings[channel].muted = muted;
    this.applyGain(channel);
    this.emit();
  }
  setVolume(channel: AudioChannel, value: number): void {
    this.settings[channel].volume = Number.isFinite(value)
      ? Math.max(0, Math.min(1, value))
      : 0;
    this.applyGain(channel);
  }
  private applyGain(channel: AudioChannel): void {
    const setting = this.settings[channel];
    this.synth.gain(channel, setting.muted ? 0 : setting.volume);
  }
  disconnect(): void {
    this.save();
    this.cues.reset();
    this.stopPlayback();
  }
  message(message: ServerMessage): void {
    if (message.type === "event") this.cues.event(message);
    else if (message.type === "snapshot" && this.cues.snapshot(message))
      this.playing = true;
  }
  /** Broadcast-style stings for the instant replay: a riser as the bars come in, a thump at the impact, a fall as play returns. */
  replayCue(kind: "in" | "impact" | "out"): void {
    if (!this.unlocked || this.silenced) return;
    playReplayCue(this.synth, kind);
  }
  private cue(type: string, identity = 0): void {
    if (!this.unlocked || this.silenced) return;
    playRoomCue(this.synth, type, identity);
  }
}
