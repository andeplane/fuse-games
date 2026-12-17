import type {
  AudioLike,
  GameAudioDependencies,
  GainLike,
  GameAudio,
  AudioPrefs,
} from "./game-audio.js";
import type { loopingMusic } from "./game-playlist.js";
export function audioOutput(
  deps: GameAudioDependencies,
  prefs: AudioPrefs,
  forcedMute: boolean,
) {
  let context: AudioLike | undefined,
    effects: GainLike | undefined,
    musicBus: GainLike | undefined,
    duckBus: GainLike | undefined,
    unlocked = false,
    hidden = false;
  const hums: GainLike[] = [];
  const ensure = (): AudioLike | undefined => {
    if (forcedMute) return undefined;
    if (!context) {
      context = deps.open();
      if (context) {
        effects = context.createGain();
        musicBus = context.createGain();
        duckBus = context.createGain();
        duckBus.connect(musicBus);
        musicBus.connect(context.destination);
        effects.connect(context.destination);
        applyLevels();
      }
    }
    return context;
  };
  const audible = () =>
    !forcedMute &&
    !prefs.muted &&
    !hidden &&
    unlocked &&
    context?.state === "running";
  const applyLevels = () => {
    if (!context || !effects || !musicBus) return;
    const at = context.currentTime;
    const silent = prefs.muted ? 0 : 1;
    effects.gain.setValueAtTime(prefs.effects * silent, at);
    musicBus.gain.setValueAtTime(prefs.music * 0.7 * silent, at);
  };
  const output = (): GainLike | undefined => (audible() ? effects : undefined);
  return {
    prefs,
    ensure,
    applyLevels,
    audible,
    output,
    hums,
    context: () => context,
    active: () => unlocked && !hidden,
    get unlocked() {
      return unlocked;
    },
    unlock() {
      unlocked = true;
    },
    get hidden() {
      return hidden;
    },
    hide(value: boolean) {
      hidden = value;
    },
    get musicBus() {
      return musicBus;
    },
    get duckBus() {
      return duckBus;
    },
  };
}
export type AudioOutput = ReturnType<typeof audioOutput>;
export function playbackControls(
  bus: AudioOutput,
  music: ReturnType<typeof loopingMusic>,
  forcedMute: boolean,
): Pick<GameAudio, "unlock" | "setHidden"> {
  const { ensure, hums } = bus;
  const { syncMusic } = music;
  return {
    unlock() {
      if (forcedMute) return;
      const audio = ensure();
      if (!audio) return;
      bus.unlock();
      if (audio.state === "running") {
        syncMusic();
        return;
      }
      music.unlock(bus.hidden);
      void audio.resume().then(
        () => syncMusic(),
        () => {
          // Resume is refused until a real gesture; the next one retries.
        },
      );
    },
    setHidden(value) {
      if (bus.hidden === value) return;
      bus.hide(value);
      const context = bus.context();
      // Pause the song itself too: not every browser stops a media element when its context is suspended.
      if (value) music.pause();
      // A hum would otherwise hold its last note when the frames stop; the next frame's `set` brings it back.
      if (value && context)
        for (const gain of hums) {
          gain.gain.cancelScheduledValues(context.currentTime);
          gain.gain.setValueAtTime(0, context.currentTime);
        }
      if (context && bus.unlocked) {
        if (value) void context.suspend().catch(() => undefined);
        else
          void context.resume().then(
            () => syncMusic(),
            () => undefined,
          );
      }
    },
  };
}
