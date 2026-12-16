import { el, type TopBarSound } from "fuse-ui";
import {
  AudioDirector,
  AUDIO_CHANNELS as CHANNELS,
  type AudioChannel,
} from "./audio-director.js";
import {
  DEFAULT_VOLUME,
  WebAudioSynth,
  browserMediaSession,
} from "./browser-audio.js";
export { DEFAULT_VOLUME, browserMediaSession } from "./browser-audio.js";
import {
  RADIO_KEY,
  loadRadio,
  parseRadio,
  radioShortcut,
  saveRadio,
} from "./radio.js";
import { createRadioPanel } from "./radio-panel.js";
import { safeStorage, type SafeStorage } from "./safe-storage.js";
import { bindAudioSession } from "./audio-session.js";
import {
  bindMediaSession,
  radioMediaActions,
  type MediaSessionPort,
} from "./radio-media-session.js";

const RADIO_REFRESH_MS = 500;
const RADIO_SAVE_MS = 2000;
export const AUDIO_SETTINGS_KEY = "fuse-riders-audio";
export interface AudioSettings {
  muted: Record<AudioChannel, boolean>;
  volume: Record<AudioChannel, number>;
}
export interface GameAudioOptions {
  /** Plays music without waiting for a match, for the landing page and a room that has not connected yet. */
  background?: boolean;
  storage?: SafeStorage;
  /** Opens the radio from the Ctrl+A shortcut. */
  toggleRadio?: () => void;
  /** The OS media session to mirror the radio onto; defaults to the browser's, or none. */
  mediaSession?: MediaSessionPort;
  /** Music starts off until the listener turns it on; defaults to true on touch devices, where nothing can play before a tap anyway. */
  musicOffByDefault?: boolean;
  /** The host carrying iOS's `audioSession`; defaults to `navigator`. */
  audioSessionHost?: object;
}
export interface GameAudio {
  master: TopBarSound;
  director: AudioDirector;
  controls: HTMLElement;
  mixer: HTMLElement;
  unlock: (confirm?: boolean) => void;
}

/** Phones and tablets: a touch-first device, where no track can play before the first tap. */
const touchDevice = (): boolean =>
  typeof matchMedia === "function" &&
  matchMedia("(hover: none) and (pointer: coarse)").matches;
const volumeOf = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.min(1, value))
    : fallback;
/** `?mute` (any value but `0`/`false`) silences music and effects for this load only, without touching the stored
 * choice — for agents and automated testing, where many pages can be open and playing at once. */
export function mutedByQuery(search: string = location.search): boolean {
  const value = new URLSearchParams(search).get("mute");
  return value !== null && value !== "0" && value !== "false";
}
/**
 * Mute and volume have to survive the full page load between the landing page and a room. `musicOffByDefault`
 * is the first-visit default only; a stored choice wins either way.
 */
export function loadAudioSettings(
  storage: SafeStorage,
  musicOffByDefault = false,
): AudioSettings {
  const settings: AudioSettings = {
    muted: { music: musicOffByDefault, effects: false },
    volume: { ...DEFAULT_VOLUME },
  };
  try {
    const stored: unknown = JSON.parse(
      storage.getItem(AUDIO_SETTINGS_KEY) ?? "null",
    );
    if (!stored || typeof stored !== "object") return settings;
    const { muted, volume } = stored as { muted?: unknown; volume?: unknown };
    for (const channel of CHANNELS) {
      if (muted && typeof muted === "object")
        settings.muted[channel] =
          (muted as Record<string, unknown>)[channel] === true;
      if (volume && typeof volume === "object")
        settings.volume[channel] = volumeOf(
          (volume as Record<string, unknown>)[channel],
          DEFAULT_VOLUME[channel],
        );
    }
  } catch {
    /* Corrupt or blocked storage falls back to the defaults. */
  }
  return settings;
}

/** Text fields keep Ctrl+A for select-all; sliders and buttons do not need it. */
const editable = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement ||
  target instanceof HTMLSelectElement ||
  (target instanceof HTMLElement && target.isContentEditable) ||
  (target instanceof HTMLInputElement &&
    ![
      "range",
      "checkbox",
      "radio",
      "button",
      "submit",
      "reset",
      "color",
      "file",
      "image",
    ].includes(target.type));
function listenForRadioChoices(director: AudioDirector) {
  // Another tab's playlist, loop and source choices take effect here; what each tab is playing stays its own.
  window.addEventListener("storage", (event) => {
    // Cleared storage (newValue null) is not a choice; unchanged choices (another tab's periodic save) need no redraw.
    if (event.key !== RADIO_KEY || event.newValue === null) return;
    const { loopSong, loopPlaylist, source, playlist } = parseRadio(
        event.newValue,
      ),
      state = director.state;
    if (
      loopSong === state.loopSong &&
      loopPlaylist === state.loopPlaylist &&
      source === state.source &&
      playlist.join() === state.playlist.join()
    )
      return;
    director.adoptChoices({ loopSong, loopPlaylist, source, playlist });
  });
}

function masterSound(
  allMuted: () => boolean,
  setAllMuted: (value: boolean) => void,
  unlock: GameAudio["unlock"],
  rendered: Set<() => void>,
): TopBarSound {
  return {
    enabled: () => !allMuted(),
    forcedMute: mutedByQuery(),
    setEnabled(on) {
      if (mutedByQuery()) return;
      setAllMuted(!on);
      if (on) unlock();
    },
    onChange(changed) {
      rendered.add(changed);
      return () => rendered.delete(changed);
    },
  };
}
function createDirector(
  storage: SafeStorage,
  preview: boolean,
  showState: (ok: boolean) => void,
) {
  const director: AudioDirector = new AudioDirector(
    new WebAudioSynth(
      showState,
      () => director.trackEnded(),
      () => director.mediaPaused(),
      () => director.mediaResumed(),
    ),
    { ...loadRadio(storage), paused: true },
    // A periodic save records only where this tab is, merged over the stored choices, so a second open tab cannot revert
    // a playlist or loop change made in the first. Choice changes write everything.
    (state, kind) => {
      if (preview) return;
      saveRadio(
        storage,
        kind === "all"
          ? state
          : {
              ...loadRadio(storage),
              track: state.track,
              position: state.position,
              paused: state.paused,
            },
      );
    },
  );
  return director;
}
type AudioControls = {
  director: AudioDirector;
  settings: AudioSettings;
  preview: boolean;
  storage: SafeStorage;
};
function audioControls(
  { director, settings, preview, storage }: AudioControls,
  options: GameAudioOptions,
) {
  for (const channel of CHANNELS) {
    director.setVolume(channel, settings.volume[channel]);
    director.setMuted(channel, settings.muted[channel]);
  }
  const rendered = new Set<() => void>();
  const store = () =>
    storage.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(settings));
  const setMuted = (channel: AudioChannel, value: boolean) => {
    if (preview) return;
    settings.muted[channel] = value;
    refreshSession(); // Before the director starts the track, so it starts in the right session.
    director.setMuted(channel, value);
    store();
    for (const render of rendered) render();
  };
  const allMuted = () => settings.muted.music && settings.muted.effects;
  const setAllMuted = (value: boolean) => {
    setMuted("music", value);
    setMuted("effects", value);
  };
  const setVolume = (channel: AudioChannel, value: number) => {
    if (preview) return;
    settings.volume[channel] = value;
    director.setVolume(channel, value);
    store();
    refreshSession();
  };
  // iOS: a radio that is on plays behind the lock screen and in the background (a playback session); with the
  // music off the page is ambient, so the silent switch mutes the effects. See `audio-session.ts`.
  const refreshSession = bindAudioSession(
    {
      musicOn: () =>
        !settings.muted.music &&
        settings.volume.music > 0 &&
        !director.state.paused,
      hidden: () => document.hidden,
    },
    options.audioSessionHost,
  );
  director.subscribe(refreshSession);
  return {
    rendered,
    setMuted,
    setVolume,
    setAllMuted,
    allMuted,
    refreshSession,
  };
}
type MuteControls = ReturnType<typeof audioControls>;
function bindRadioMedia(
  { director, settings }: AudioControls,
  { setMuted }: MuteControls,
  options: GameAudioOptions,
  unlock: GameAudio["unlock"],
) {
  // Lock screen, CarPlay and car browsers show the track and drive the radio's own queue (#135). "Playing" is the media
  // element's own state: iOS suspends the effects AudioContext on lock while the element plays on. The panel's clock refreshes it.
  const media = bindMediaSession(
    options.mediaSession ?? browserMediaSession(),
    {
      title: () => director.trackTitle,
      playing: () => director.audible(),
      position: () => director.position(),
      duration: () => director.duration(),
      subscribe: (listener) => director.subscribe(listener),
    },
    radioMediaActions(
      {
        paused: () => director.state.paused,
        togglePause: () => director.togglePause(),
        previousTrack: () => director.previousTrack(),
        nextTrack: () => director.nextTrack(),
      },
      {
        muted: () => settings.muted.music,
        unmute: () => setMuted("music", false),
      },
      () => unlock(),
    ),
  );
  return media;
}
function listenForActivation(
  enable: HTMLButtonElement,
  unlock: GameAudio["unlock"],
) {
  // Gestures unlock effects and allow a user-requested track to resume.
  // These stay for the page's life rather than being released on the first success: a running AudioContext
  // is not proof the track plays, and an OS interruption can pause it much later. unlock() is idempotent.
  // iOS counts touchend, pointerup and click as activation, not a touch pointerdown or touchstart (#134): listen to all of them.
  for (const type of [
    "pointerdown",
    "pointerup",
    "touchstart",
    "touchend",
    "click",
    "keydown",
  ] as const)
    document.addEventListener(type, () => unlock(), { passive: true });
  enable.addEventListener("click", () => unlock(true));
}
function listenForShortcuts(
  settings: AudioSettings,
  options: GameAudioOptions,
  { setAllMuted, allMuted, setMuted }: MuteControls,
) {
  // Ctrl+A radio, Ctrl+M everything, Ctrl+Alt+M music, Ctrl+Alt+E effects. Capture phase, ahead of game keys.
  window.addEventListener(
    "keydown",
    (event) => {
      const shortcut = radioShortcut(event);
      if (!shortcut || editable(event.target)) return;
      event.preventDefault();
      if (event.repeat) return;
      if (shortcut === "radio") options.toggleRadio?.();
      else if (shortcut === "muteAll") setAllMuted(!allMuted());
      else {
        const channel = shortcut === "muteMusic" ? "music" : "effects";
        setMuted(channel, !settings.muted[channel]);
      }
    },
    { capture: true },
  );
}
function listenForVisibility(
  director: AudioDirector,
  refreshSession: () => void,
  unlock: GameAudio["unlock"],
) {
  // Alt-tabbing must not restart the soundtrack, so a hidden tab keeps its track and only drops effect cues.
  // Coming back re-resumes the context, which the browser may have suspended while the tab was away.
  document.addEventListener("visibilitychange", () => {
    refreshSession();
    director.setEffectsSilenced(document.hidden);
    if (document.hidden) director.save();
    else {
      director.resume();
      unlock();
    }
  });
  window.addEventListener("pagehide", () => director.disconnect()); // Saves the position before stopping.
}
/**
 * One Fuse Riders Radio per page: a car-radio panel over persisted audio settings and radio state. Every page
 * is a full load, so continuity between the landing page, rooms and the TV is the saved track and position.
 */
export function createGameAudio(
  deviceLabel = "TV",
  options: GameAudioOptions = {},
): GameAudio {
  const storage = options.storage ?? safeStorage(() => localStorage);
  const settings = loadAudioSettings(
    storage,
    options.musicOffByDefault ?? touchDevice(),
  );
  const preview = mutedByQuery();
  if (preview) {
    settings.muted.music = true;
    settings.muted.effects = true;
  }
  const enable = el("button", "", "audio-enable");
  enable.type = "button";
  enable.disabled = preview;
  enable.textContent = `Enable ${deviceLabel} audio`;
  let running = false;
  const showState = (ok: boolean) => {
    running = ok;
    const text = ok
      ? `${deviceLabel} audio enabled · test sound`
      : `Enable / resume ${deviceLabel} audio`;
    if (enable.textContent !== text) enable.textContent = text;
    enable.setAttribute("aria-pressed", String(ok));
    render(); // The display dims while audio is not running.
  };
  const director = createDirector(storage, preview, showState);
  const panel = el("div", "", "audio-panel radio");
  panel.setAttribute("aria-label", "Fuse Riders Radio");
  const context = { director, settings, preview, storage };
  const controls = audioControls(context, options);
  const { rendered, setAllMuted, allMuted, refreshSession } = controls;
  const media = bindRadioMedia(context, controls, options, () => unlock());
  const unlock = (confirm = false) => {
    void director.unlock(confirm).then((ok) => {
      showState(ok);
      if (ok) director.update();
    });
  };
  listenForActivation(enable, unlock);
  const { render, renderTime, mixer } = createRadioPanel(
    {
      director,
      preview,
      unlock,
      panel,
      enable,
      isIdle: () => settings.muted.music || !running,
      refresh() {
        media.refresh();
        for (const render of rendered) render(); // The music toggle follows what is audible, which no event announces.
      },
    },
    { ...controls, settings, preview },
  );
  director.subscribe(render);
  render(); // Mute changes reach it through the director as well.
  listenForShortcuts(settings, options, controls);
  setInterval(renderTime, RADIO_REFRESH_MS);
  setInterval(() => director.save(), RADIO_SAVE_MS);
  listenForRadioChoices(director);
  listenForVisibility(director, refreshSession, unlock);
  if (options.background) director.playBackground();
  unlock(); // The context may need a gesture before effects can play.
  return {
    director,
    master: masterSound(allMuted, setAllMuted, unlock, rendered),
    controls: panel,
    mixer,
    unlock,
  };
}
