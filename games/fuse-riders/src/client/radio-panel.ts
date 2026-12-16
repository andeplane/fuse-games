import { el } from "fuse-ui";
import {
  MUSIC_TRACKS,
  AUDIO_CHANNELS,
  type AudioDirector,
  type AudioChannel,
} from "./audio-director.js";
import {
  RADIO_SHORTCUT_HINT,
  formatTrackTime,
  radioQueue,
  trackById,
  type RadioSource,
  type TrackId,
} from "./radio.js";
import type { AudioSettings, GameAudio } from "./game-audio.js";

type RadioControls = {
  director: AudioDirector;
  preview: boolean;
  unlock: GameAudio["unlock"];
};
type AudioMixer = {
  preview: boolean;
  settings: AudioSettings;
  rendered: Set<() => void>;
  setVolume: (channel: AudioChannel, value: number) => void;
  setMuted: (channel: AudioChannel, value: boolean) => void;
};

type State = AudioDirector["state"];
type KeyLabel = { className: string; text: string; label: string };
function radioButton(preview: boolean, unlock: GameAudio["unlock"]) {
  return ({ className, text, label }: KeyLabel, action: () => void) => {
    const button = el("button", text, className);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.disabled = preview;
    button.addEventListener("click", () => {
      unlock();
      action();
    });
    return button;
  };
}
type KeyButton = ReturnType<typeof radioButton>;
function radioModes(director: AudioDirector, preview: boolean) {
  const toggle = (text: string, action: () => void) => {
    const button = el("button", text, "radio-toggle");
    button.type = "button";
    button.disabled = preview;
    button.addEventListener("click", action);
    return button;
  };
  const loopSong = toggle("LOOP SONG", () =>
    director.setLoopSong(!director.state.loopSong),
  );
  const loopPlaylist = toggle("LOOP PLAYLIST", () =>
    director.setLoopPlaylist(!director.state.loopPlaylist),
  );
  const sources: Record<RadioSource, HTMLButtonElement> = {
    all: toggle("ALL TRACKS", () => director.setSource("all")),
    playlist: toggle("MY PLAYLIST", () => director.setSource("playlist")),
  };
  const modes = el("div", "", "radio-modes");
  modes.append(sources.all, sources.playlist, loopSong, loopPlaylist);
  return {
    modes,
    show(state: State) {
      loopSong.setAttribute("aria-pressed", String(state.loopSong));
      loopPlaylist.setAttribute("aria-pressed", String(state.loopPlaylist));
      for (const source of ["all", "playlist"] as const)
        sources[source].setAttribute(
          "aria-pressed",
          String(state.source === source),
        );
    },
  };
}
function trackFlags(state: State, queue: ReturnType<typeof radioQueue>) {
  return [
    state.loopSong ? "RPT1" : "",
    queue === state.playlist ? `LIST${state.loopPlaylist ? "⟳" : ""}` : "ALL",
  ]
    .filter(Boolean)
    .join(" ");
}
function radioDisplay({ director, preview, unlock }: RadioControls) {
  // Head unit: display and transport keys.
  const lcd = el("div", "", "radio-lcd");
  lcd.setAttribute("role", "group");
  lcd.setAttribute("aria-label", "Now playing");
  const band = el("div", "", "radio-band");
  band.append(el("span", "FUSE RIDERS RADIO"), el("span", "FM 88.8"));
  const title = el("div", "", "radio-title");
  const titleText = el("span");
  const equalizer = el("span", "", "radio-eq");
  equalizer.setAttribute("aria-hidden", "true");
  equalizer.append(...Array.from({ length: 4 }, () => el("i")));
  title.append(titleText, equalizer);
  const readout = el("div", "", "radio-readout");
  const trackNumber = el("span"),
    time = el("span"),
    flags = el("span");
  readout.append(trackNumber, time, flags);
  lcd.append(band, title, readout);
  const key = radioButton(preview, unlock);
  const playPause = key(
    { className: "radio-play", text: "▶", label: "Play" },
    () => director.togglePause(),
  );
  const transport = el("div", "", "radio-transport");
  transport.append(
    key({ className: "", text: "⏮", label: "Previous track" }, () =>
      director.previousTrack(),
    ),
    playPause,
    key({ className: "", text: "⏭", label: "Next track" }, () =>
      director.nextTrack(),
    ),
  );
  const unit = el("div", "", "radio-unit");
  unit.append(lcd, transport);
  const modeButtons = radioModes(director, preview);
  return {
    time,
    unit,
    modes: modeButtons.modes,
    key,
    show(state: AudioDirector["state"], idle: () => boolean) {
      const queue = radioQueue(state);
      const index = queue.indexOf(state.track);
      if (titleText.textContent !== director.trackTitle)
        titleText.textContent = director.trackTitle;
      trackNumber.textContent =
        index < 0
          ? "--/--"
          : `${String(index + 1).padStart(2, "0")}/${String(queue.length).padStart(2, "0")}`;
      flags.textContent = trackFlags(state, queue);
      const action = state.paused ? "Play" : "Pause";
      playPause.textContent = state.paused ? "▶" : "⏸";
      playPause.setAttribute("aria-label", action);
      playPause.title = action;
      lcd.classList.toggle("idle", state.paused || idle());
      modeButtons.show(state);
    },
  };
}
const VOLUME_PERCENT_MAX = 100;
function volumeRow(
  channel: AudioChannel,
  { preview, settings, setVolume }: AudioMixer,
) {
  const label = channel === "music" ? "Music" : "Effects";
  const row = el("label", `${label} volume`);
  const slider = el("input");
  slider.type = "range";
  slider.disabled = preview;
  slider.min = "0";
  slider.max = String(VOLUME_PERCENT_MAX);
  slider.value = String(
    Math.round(settings.volume[channel] * VOLUME_PERCENT_MAX),
  );
  slider.setAttribute("aria-label", `${label} volume`);
  slider.addEventListener("input", () =>
    setVolume(channel, Number(slider.value) / VOLUME_PERCENT_MAX),
  );
  row.append(slider);
  return row;
}
function muteButton(
  channel: AudioChannel,
  { preview, settings, setMuted, rendered }: AudioMixer,
) {
  const label = channel === "music" ? "Music" : "Effects";
  const mute = el("button", `Mute ${label.toLowerCase()}`, "radio-toggle");
  mute.type = "button";
  mute.disabled = preview;
  const renderMute = () => {
    const pressed = String(settings.muted[channel]);
    if (mute.getAttribute("aria-pressed") !== pressed)
      mute.setAttribute("aria-pressed", pressed);
  };
  rendered.add(renderMute);
  renderMute();
  mute.addEventListener("click", () =>
    setMuted(channel, !settings.muted[channel]),
  );
  return mute;
}
function createMixer(controls: AudioMixer) {
  const mixer = el("div", "", "radio-mixer");
  for (const channel of AUDIO_CHANNELS) {
    mixer.append(volumeRow(channel, controls), muteButton(channel, controls));
  }
  return mixer;
}
function trackRow(
  {
    director,
    preview,
    key,
  }: { director: AudioDirector; preview: boolean; key: KeyButton },
  id: TrackId,
  source: RadioSource,
) {
  const { title: name } = trackById(id);
  const listed = director.state.playlist.includes(id);
  const play = key(
    { className: "radio-track", text: name, label: `Play ${name}` },
    () => director.play(id, source),
  );
  if (director.state.track === id) play.setAttribute("aria-current", "true");
  const edit = el("button", listed ? "−" : "+", "radio-track-edit");
  edit.type = "button";
  edit.disabled = preview;
  const editLabel = listed
    ? `Remove ${name} from playlist`
    : `Add ${name} to playlist`;
  edit.setAttribute("aria-label", editLabel);
  edit.title = editLabel;
  edit.setAttribute("aria-pressed", String(listed));
  edit.addEventListener("click", () => director.togglePlaylist(id));
  const row = el("li");
  row.append(play, edit);
  return row;
}
function radioLists(director: AudioDirector, preview: boolean, key: KeyButton) {
  const tracks = el("ol", "", "radio-tracks"),
    playlist = el("ol", "", "radio-tracks"),
    playlistHeading = el("h3");
  const row = (id: TrackId, source: RadioSource) =>
    trackRow({ director, preview, key }, id, source);
  let listsKey = "";
  return {
    tracks,
    playlistHeading,
    playlist,
    show(state: AudioDirector["state"]) {
      // Lists rebuild only when their content changes, so the clock and volume drags do not churn the DOM.
      const key = `${state.track}|${state.source}|${state.playlist.join()}`;
      if (key !== listsKey) {
        listsKey = key;
        tracks.replaceChildren(
          ...MUSIC_TRACKS.map((track) => row(track.id, "all")),
        );
        playlistHeading.textContent = `MY PLAYLIST (${state.playlist.length})`;
        playlist.replaceChildren(
          ...(state.playlist.length
            ? state.playlist.map((id) => row(id, "playlist"))
            : [
                el(
                  "li",
                  "Add tracks with + to build your playlist.",
                  "radio-empty",
                ),
              ]),
        );
      }
    },
  };
}
type PanelControls = RadioControls & {
  panel: HTMLElement;
  enable: HTMLButtonElement;
  isIdle: () => boolean;
  refresh: () => void;
};
export function createRadioPanel(
  { director, preview, unlock, panel, enable, isIdle, refresh }: PanelControls,
  mix: AudioMixer,
) {
  const display = radioDisplay({ director, preview, unlock });

  const { time, unit, modes } = display;
  const mixer = createMixer(mix);
  const lists = radioLists(director, preview, display.key);
  const { tracks, playlistHeading, playlist } = lists;
  panel.append(
    unit,
    enable,
    modes,
    el("h3", "TRACKS"),
    tracks,
    playlistHeading,
    playlist,
    el("small", RADIO_SHORTCUT_HINT, "radio-hint"),
  );

  const renderTime = () => {
    const text = `${formatTrackTime(director.position())} / ${formatTrackTime(director.duration())}`;
    if (time.textContent !== text) time.textContent = text;
    refresh();
  };
  function render() {
    const state = director.state;
    display.show(state, isIdle);
    lists.show(state);
    renderTime();
  }
  return { render, renderTime, mixer };
}
