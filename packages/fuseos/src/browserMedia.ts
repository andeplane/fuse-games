import { createRecordingLoader } from "./sounds/recordings";
import { LocalStorageSoundPrefsStore } from "./sounds/soundPrefsStore";
import type { SoundAudioContext } from "./sounds/soundService";
import { documentGestures, WebAudioSoundService } from "./sounds/soundService";
import { loadSynth } from "./sounds/synth";
import { WEBAMP_OPTIONS } from "./winamp/webampLayout";
import type { WinampDeps } from "./winamp/winampDepsContext";
import { defaultWinampDeps } from "./winamp/winampDepsContext";
export function browserMedia(muted: boolean) {
  // Webamp ships its own React and the classic skin inlined; loaded only when Winamp opens.
  const winampDeps: WinampDeps = {
    ...defaultWinampDeps,
    createPlayer: async () => {
      const { default: Webamp } = await import("webamp");
      return new Webamp(WEBAMP_OPTIONS);
    },
  };

  // System sounds: synthesised (or, for the drive, a recording fetched) on first use, and only after the first click or key press (autoplay policy).
  // `?mute` silences them all, as it does the games.
  const sounds = new WebAudioSoundService({
    createContext: (): SoundAudioContext | undefined =>
      typeof AudioContext === "undefined" ? undefined : new AudioContext(),
    prefs: new LocalStorageSoundPrefsStore(),
    muted,
    loadSynth,
    // The floppy drive is a real recording (CC0), fetched on its first play; the synthesiser is the fallback.
    loadRecording: createRecordingLoader((url) => window.fetch(url)),
    gestures: documentGestures(window),
  });
  return { winampDeps, sounds };
}
