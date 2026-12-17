import { button } from "./dom.js";
import { ALL_SONGS, type Song, type MusicMedia } from "fuse-music";
import { createRadio } from "./radio.js";
import { browserPlaytestFor } from "./playtest.js";
import { safeStorage } from "./safe-storage.js";
import { installTouchGuard } from "./touch-guard.js";
import {
  barLayout,
  bindBarAccount,
  moveBarContent,
  orderMenuActions,
  type BarLayout,
} from "./top-bar-layout.js";
import { installNavigation, installClosing } from "./top-bar-navigation.js";

export interface TopBarOptions {
  element: HTMLElement;
  brand?: HTMLElement;
  account?: HTMLElement;
  gameId?: string;
  /** This game's master switch: music and effects change together. */
  sound?: TopBarSound;
  /** Local controls, refreshed each time Player options opens. */
  playerOptions?: () => HTMLElement;
  /** Release an active binding capture or calibration when leaving Player options. */
  onPlayerOptionsClose?: () => void;
  /** Existing radio playback controls for a game that supplies its own music player. */
  radioControls?: HTMLElement;
  /** Omit for the full shared catalogue, pass a game's selection, or false for a custom radio UI. */
  music?: readonly Song[] | false;
  /** The browser media boundary; tests and embedded hosts can supply their own player surface. */
  createMusicMedia?: () => MusicMedia;
  /** Release held inputs on open. On close a running game can focus its play surface. */
  onOpenChange?: (open: boolean) => void;
}
export interface TopBarSound {
  enabled(): boolean;
  setEnabled(enabled: boolean): void;
  readonly forcedMute?: boolean;
  onChange?(changed: () => void): () => void;
}
interface InstalledBar {
  refresh(options: TopBarOptions): void;
  openRadio(): void;
}
const installed = new WeakMap<HTMLElement, InstalledBar>();
const radios = new WeakMap<Document, ReturnType<typeof createRadio>>();

/** Opens the shared Radio view from a game's keyboard shortcut. */
export function openTopBarRadio(element: HTMLElement): void {
  installed.get(element)?.openRadio();
}

function sharedRadio(doc: Document, options: TopBarOptions) {
  const customRadio = options.music === false;
  let radio = customRadio ? undefined : radios.get(doc);
  if (
    !radio &&
    !customRadio &&
    options.gameId &&
    doc.defaultView &&
    (options.createMusicMedia || typeof doc.defaultView.Audio === "function")
  ) {
    const win = doc.defaultView;
    const preview = new URLSearchParams(win.location?.search ?? "").has("mute");
    radio = createRadio(
      doc,
      import.meta.env?.BASE_URL ?? "/",
      options.createMusicMedia ?? (() => new win.Audio()),
      preview,
      options.music || ALL_SONGS,
      safeStorage(() => win.localStorage),
      true,
    );
    radios.set(doc, radio);
    win.addEventListener("pagehide", (event) => {
      if (!event.persisted) radio?.destroy();
    });
    for (const type of [
      "pointerdown",
      "pointerup",
      "touchend",
      "keydown",
      "click",
    ])
      doc.addEventListener(type, () => radio?.player.unlock(), {
        passive: true,
      });
  }
  return radio;
}
function detailNavigation(
  {
    root,
    menu,
    channel,
    preferences,
    radioEntry,
    optionsEntry,
    custom,
  }: BarLayout,
  options: TopBarOptions,
  radio: ReturnType<typeof sharedRadio>,
) {
  let activeEntry: HTMLButtonElement | undefined;
  let transport = options.radioControls ?? radio?.element;
  let playerOptions = options.playerOptions;
  let onPlayerOptionsClose = options.onPlayerOptionsClose;
  const gameMenu = () => {
    if (activeEntry === optionsEntry) onPlayerOptionsClose?.();
    activeEntry = undefined;
    channel.hidden = preferences.hidden = true;
    menu.body.hidden = false;
  };
  const back = () => {
    const from = activeEntry;
    if (!from) return menu.dialog.close();
    gameMenu();
    menu.show({ title: "Game menu" });
    from.focus();
  };
  menu.back.onclick = back;
  menu.dialog.addEventListener("cancel", (event) => {
    if (activeEntry) {
      event.preventDefault();
      back();
    }
  });
  const enter = (entry: HTMLButtonElement, detail: HTMLElement) => {
    if (activeEntry) gameMenu();
    activeEntry = entry;
    menu.body.hidden = true;
    detail.hidden = false;
    menu.show({ title: entry.textContent! });
    menu.back.focus();
  };
  radioEntry.onclick = () => {
    if (transport && transport.parentElement !== channel)
      channel.replaceChildren(transport);
    enter(radioEntry, channel);
  };
  optionsEntry.onclick = () => {
    if (radio && radio.volumeControl.parentElement !== preferences)
      preferences.insertBefore(radio.volumeControl, custom);
    if (playerOptions) custom.replaceChildren(playerOptions());
    enter(optionsEntry, preferences);
  };
  return {
    gameMenu,
    activeRadio: () => activeEntry === radioEntry,
    hasOptions: () => Boolean(playerOptions),
    refresh(next: TopBarOptions) {
      playerOptions = next.playerOptions ?? playerOptions;
      custom.hidden = !playerOptions;
      onPlayerOptionsClose = next.onPlayerOptionsClose ?? onPlayerOptionsClose;
      if (next.radioControls) {
        transport = next.radioControls;
        if (root.contains(transport) && transport.parentElement !== channel)
          channel.replaceChildren(transport);
      }
      radioEntry.hidden = !transport;
    },
  };
}
function soundButtons(
  { sound, master }: BarLayout,
  radio: ReturnType<typeof sharedRadio>,
) {
  let soundControl: TopBarSound | undefined;
  let releaseSound: (() => void) | undefined;
  const renderSound = () => {
    radio?.setMuted(Boolean(soundControl && !soundControl.enabled()));
    sound.hidden = !soundControl;
    const on = Boolean(
      soundControl && !soundControl.forcedMute && soundControl.enabled(),
    );
    const label = on ? "🔊 Sound on" : "🔇 Sound off";
    if (sound.textContent !== label) sound.textContent = label;
    sound.setAttribute("aria-label", on ? "Sound on" : "Sound off");
    sound.setAttribute("aria-pressed", String(on));
    sound.disabled = Boolean(soundControl?.forcedMute);
    sound.title = soundControl?.forcedMute
      ? "Sound off for this preview"
      : "Toggle music and sound effects";
    master.textContent = on ? "Sound on" : "Sound off";
    master.hidden = sound.hidden;
    master.disabled = sound.disabled;
    master.setAttribute("aria-pressed", String(on));
  };
  return {
    renderSound,
    hasSound: () => Boolean(soundControl),
    refresh(next: TopBarOptions) {
      if (next.sound && next.sound !== soundControl) {
        releaseSound?.();
        soundControl = next.sound;
        releaseSound = soundControl.onChange?.(renderSound);
      }
      renderSound();
    },
    bind() {
      sound.onclick = () => {
        if (soundControl && !soundControl.forcedMute) {
          soundControl.setEnabled(!soundControl.enabled());
          renderSound();
        }
      };
      master.onclick = () => sound.click();
    },
  };
}
function addRecordingAction(
  { doc, menu }: BarLayout,
  playtest: NonNullable<ReturnType<typeof browserPlaytestFor>>,
) {
  const recording = button(
    "Start recording",
    "fui-playtest-recording-toggle",
    doc,
  );
  recording.hidden = true;
  recording.onclick = () => {
    if (menu.dialog.open) menu.dialog.close();
    playtest.toggleRecording();
  };
  playtest.watchRecording((state) => {
    recording.hidden = !state.available;
    recording.disabled = state.busy;
    recording.textContent = state.busy
      ? "Recording…"
      : state.active
        ? "Stop recording"
        : "Start recording";
    recording.setAttribute("aria-pressed", String(state.active));
  });
  menu.body.append(recording);
}
function playtestActions(bar: BarLayout) {
  const { menu, doc } = bar;
  let report: HTMLButtonElement | undefined;
  return function update(next: TopBarOptions) {
    if (next.gameId && !report) {
      const playtest = browserPlaytestFor(doc, next.gameId);
      report = button("Report · Ctrl+X", "fui-playtest-trigger", doc);
      report.onclick = () => {
        if (menu.dialog.open) menu.dialog.close();
        playtest?.openReport();
      };
      menu.body.append(report);
      if (playtest) addRecordingAction(bar, playtest);
    }
  };
}
/** Shared overlay navigation. Existing game/account controls retain their handlers and game-specific data. */
export function createTopBar(options: TopBarOptions): HTMLElement {
  const root = options.element;
  const previous = installed.get(root);
  if (
    previous &&
    root.classList.contains("fui-top-bar") &&
    root.querySelector(":scope > .fui-top-bar-left")
  ) {
    previous.refresh(options);
    return root;
  }
  if (previous) installed.delete(root);
  const doc = root.ownerDocument;
  // Every game has a top bar, so every game gets the phone guard: no selection, callouts or double-tap zoom.
  installTouchGuard(doc);
  const radio = sharedRadio(doc, options);
  const bar = barLayout(root, doc, radio);
  const {
    right,
    left,
    toggle,
    menu,
    context,
    sound,
    account,
    radioEntry,
    optionsEntry,
    preferences,
  } = bar;
  const details = detailNavigation(bar, options, radio);
  const sounds = soundButtons(bar, radio);
  const { renderSound } = sounds;
  let onOpenChange = options.onOpenChange;
  const updatePlaytest = playtestActions(bar);
  const profile = bindBarAccount(bar);
  function refresh(next: TopBarOptions) {
    onOpenChange = next.onOpenChange ?? onOpenChange;
    details.refresh(next);
    sounds.refresh(next);
    profile.refresh(next);
    moveBarContent(bar);
    root.classList.add("fui-top-bar");
    optionsEntry.hidden =
      !details.hasOptions() &&
      !sounds.hasSound() &&
      !radio &&
      preferences.childElementCount === 2;
    root.dataset.fuiPreserve = "true";
    if (next.gameId) root.dataset.gameId = next.gameId;
    updatePlaytest(next);
    orderMenuActions(bar);
  }
  right.append(sound, account, toggle);
  refresh(options);
  root.append(left, right, context, menu.dialog);
  const floating = installNavigation(bar);
  toggle.onclick = () => {
    renderSound();
    onOpenChange?.(true);
    menu.show({ title: "Game menu" });
    toggle.setAttribute("aria-expanded", "true");
  };
  installClosing(bar, floating, {
    gameMenu: details.gameMenu,
    renderSound,
    closed: () => onOpenChange?.(false),
  });
  account.onclick = () => {
    profile.open();
    if (menu.dialog.open) menu.dialog.close();
  };
  sounds.bind();
  menu.body.addEventListener("click", () => {
    if (
      [...doc.querySelectorAll<HTMLDialogElement>("dialog[open]")].some(
        (dialog) => dialog !== menu.dialog,
      ) &&
      menu.dialog.open
    )
      menu.dialog.close();
  });
  installed.set(root, {
    refresh,
    openRadio() {
      if (radioEntry.hidden || details.activeRadio()) return;
      if (!menu.dialog.open) toggle.click();
      radioEntry.click();
    },
  });
  return root;
}
