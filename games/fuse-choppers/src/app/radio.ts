import { ALL_SONGS, MusicPlayer as createMusicPlayer } from "fuse-ui/music";
import type { MusicPlayer } from "fuse-ui/radio";
import type { Store } from "fuse-ui/room-session";
export const RADIO_KEY = "fuse-choppers-radio-v1";
function radioPreferences(store: Pick<Store, "getItem">) {
  let index = 0,
    repeat = false,
    level = 0.22;
  try {
    const saved: unknown = JSON.parse(store.getItem(RADIO_KEY) ?? "null");
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      const state = saved as Record<string, unknown>;
      const found = ALL_SONGS.findIndex((song) => song.id === state.track);
      if (found >= 0) index = found;
      if (typeof state.repeat === "boolean") repeat = state.repeat;
      if (typeof state.volume === "number" && Number.isFinite(state.volume))
        level = Math.max(0, Math.min(1, state.volume));
    }
  } catch {
    /* Blocked or corrupt storage uses defaults. */
  }

  return { index, repeat, level };
}

function radioVolume(
  doc: Document,
  level: number,
  onVolume: (volume: HTMLInputElement) => void,
) {
  const volume = doc.createElement("input"),
    label = doc.createElement("label");
  volume.type = "range";
  volume.min = "0";
  volume.max = "100";
  volume.value = String(Math.round(level * 100));
  volume.setAttribute("aria-label", "Radio volume");
  label.textContent = "RADIO VOLUME";
  label.append(volume);

  volume.oninput = () => onVolume(volume);
  return { volume, label };
}

function saveRadio(
  store: RadioOptions["store"],
  index: number,
  repeat: boolean,
  level: number,
) {
  try {
    store.setItem(
      RADIO_KEY,
      JSON.stringify({
        track: ALL_SONGS[index]!.id,
        repeat,
        volume: level,
      }),
    );
  } catch {
    /* Playing needs no storage. */
  }
}

function stations(doc: Document) {
  const element = doc.createElement("div"),
    status = doc.createElement("p"),
    select = doc.createElement("select");
  element.className = "fc-radio";
  element.setAttribute("aria-label", "Fuse Choppers Radio");
  status.setAttribute("role", "status");
  select.setAttribute("aria-label", "Radio track");
  for (const [i, song] of ALL_SONGS.entries()) {
    const option = doc.createElement("option");
    option.value = String(i);
    option.textContent = song.title;
    select.append(option);
  }
  const makeButton = (text: string, action: () => void) => {
    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.onclick = action;
    return button;
  };

  return { element, status, select, makeButton };
}
function renderStation(
  options: RadioOptions,
  controls: ReturnType<typeof stations>,
  buttons: {
    previous: HTMLButtonElement;
    play: HTMLButtonElement;
    next: HTMLButtonElement;
    loop: HTMLButtonElement;
  },
  radio: RadioState,
) {
  const { select, status } = controls;
  const { previous, play, next, loop } = buttons;
  const { muted, playing, repeat, index, player } = radio;
  for (const control of [previous, play, next, loop, select])
    control.disabled = muted;
  play.textContent = playing && !muted ? "PAUSE" : "PLAY";
  play.setAttribute("aria-pressed", String(playing && !muted));
  loop.textContent = repeat ? "REPEAT SONG ON" : "REPEAT SONG OFF";
  loop.setAttribute("aria-pressed", String(repeat));
  status.textContent = options.muted
    ? "Audio muted by preview URL"
    : muted
      ? "Sound is off. Turn it on in Player options."
      : player.error || ALL_SONGS[index]!.title;
  for (const option of select.querySelectorAll("option"))
    option.selected = option.value === String(index);
}
interface RadioState {
  muted: boolean;
  playing: boolean;
  repeat: boolean;
  index: number;
  player: ReturnType<typeof createMusicPlayer>;
}
interface RadioOptions {
  document: Document;
  player: MusicPlayer;
  store: Pick<Store, "getItem" | "setItem">;
  baseUrl: string;
  muted: boolean;
}

class Playback {
  playing = false;
  disposed = false;
  readonly player: ReturnType<typeof createMusicPlayer>;
  muted: boolean;
  index: number;
  level: number;
  repeat: boolean;

  constructor(
    private readonly options: RadioOptions,
    private readonly store: RadioOptions["store"],
    private readonly render: () => void,
  ) {
    this.muted = options.muted;
    const prefs = radioPreferences(store);
    this.index = prefs.index;
    this.level = prefs.level;
    this.repeat = prefs.repeat;
    this.player = createMusicPlayer(ALL_SONGS, {
      base: options.baseUrl,
      muted: options.muted,
      createMedia: () => options.player,
      onEnded: () => this.choose(this.repeat ? this.index : this.index + 1),
    });
    this.player.select(ALL_SONGS[this.index]!.id);
    this.player.setVolume(this.level);
  }
  save() {
    if (this.options.muted || this.disposed) return;
    saveRadio(this.store, this.index, this.repeat, this.level);
  }

  start() {
    if (this.playing && !this.muted && !this.disposed)
      this.player.play(ALL_SONGS[this.index]!.id);
  }
  choose(value: number) {
    if (this.muted || this.disposed || !Number.isInteger(value)) return;
    this.index = (value + ALL_SONGS.length) % ALL_SONGS.length;
    this.player.pause();
    this.player.select(ALL_SONGS[this.index]!.id);
    this.start();
    this.render();
    this.save();
  }
  toggle() {
    if (this.muted || this.disposed) return;
    this.playing = !this.playing;
    if (this.playing) this.start();
    else this.player.pause();
    this.render();
    this.save();
  }
  toggleRepeat() {
    if (this.muted || this.disposed) return;
    this.repeat = !this.repeat;
    this.render();
    this.save();
  }
  setVolume(volume: HTMLInputElement) {
    if (this.options.muted || this.disposed) return;
    this.level = Number(volume.value) / 100;
    this.player.setVolume(this.level);
    this.save();
  }
  setMuted(value: boolean) {
    if (this.options.muted || this.disposed) return;
    this.muted = value;
    this.player.setMuted(value);
    if (!value && !this.player.playing) this.start();
    this.render();
  }
}
/** Choppers' dialog and preferences; streaming and track loading belong to fuse-music. */

export function createChopperRadio(options: RadioOptions) {
  const { document: doc, store } = options;
  const state = new Playback(options, store, () => render());
  const controls = stations(doc);
  const { element, status, select, makeButton } = controls;
  const { player } = state;
  const previous = makeButton("PREVIOUS", () => state.choose(state.index - 1));
  const play = makeButton("PLAY", () => state.toggle());
  const next = makeButton("NEXT", () => state.choose(state.index + 1));
  const loop = makeButton("REPEAT SONG OFF", () => state.toggleRepeat());
  const { volume, label } = radioVolume(doc, state.level, (volume) =>
    state.setVolume(volume),
  );
  select.onchange = () => state.choose(Number(select.value));
  const render = () =>
    renderStation(options, controls, { previous, play, next, loop }, state);
  const unsubscribe = player.subscribe(() => {
    if (player.error) state.playing = false;
    render();
  });
  const transport = doc.createElement("div");
  transport.className = "fc-radio-transport";
  transport.append(previous, play, next);
  element.append(status, select, transport, loop);
  volume.disabled = options.muted;
  render();
  return {
    element,
    volumeControl: label,
    setMuted(value: boolean) {
      state.setMuted(value);
    },
    destroy() {
      if (state.disposed) return;
      state.disposed = true;
      unsubscribe();
      player.destroy();
      element.remove();
    },
  };
}
