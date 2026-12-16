import { social } from "./social.js";
import { createAppPortal } from "fuse-ui/portal";
import { createTopBar } from "fuse-ui";
import { createRoundControls, createGameMenu } from "fuse-ui";
import { createRadio } from "fuse-ui/radio";
import { EffectsAudio, browserToneSink } from "./audio.js";
import { createEntrance } from "./entrance.js";
import { createMatchShell } from "./match-shell.js";
import { createKnockoutFeed } from "./knockout-feed.js";
import {
  HOOK_CONTROLS,
  HOOK_TOUCH_CONTROLS,
  HOOK_GOAL,
} from "./control-guide.js";

import type { Store } from "./session.js";
import { el, type PlaygroundLayout } from "./playground-layout.js";
import type { SessionRuntime } from "./playground-connection.js";
export function createTopPanel(
  preferences: Store,
  muted: boolean,
  party: boolean,
) {
  const readVolume = (key: string, fallback: number) => {
    const saved = preferences.getItem(key);
    const value = Number(saved);
    return saved !== null &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 100
      ? value
      : fallback;
  };
  const effects = new EffectsAudio(muted, browserToneSink);
  const radio = createRadio(
    document,
    import.meta.env.BASE_URL,
    new Audio(),
    muted,
  );
  let soundEnabled =
    !muted && preferences.getItem("hook-havok.sound") !== "off";
  if (!soundEnabled) {
    effects.setMuted(true);
    radio.setMuted(true);
  }
  const sound = {
    forcedMute: muted,
    enabled: () => soundEnabled,
    setEnabled(on: boolean) {
      if (muted) return;
      soundEnabled = on;
      preferences.setItem("hook-havok.sound", on ? "on" : "off");
      effects.setMuted(!on);
      radio.setMuted(!on);
    },
  };
  const effectLabel = document.createElement("label"),
    effectVolume = document.createElement("input");
  effectLabel.textContent = "Effects volume ";
  effectVolume.type = "range";
  effectVolume.min = "0";
  effectVolume.max = "100";
  effectVolume.value = String(readVolume("hook-havok.effects-volume", 30));
  effects.setVolume(Number(effectVolume.value) / 100);
  effectVolume.disabled = muted;
  effectVolume.setAttribute("aria-label", "Effects volume");
  effectVolume.oninput = () => {
    preferences.setItem("hook-havok.effects-volume", effectVolume.value);
    effects.setVolume(Number(effectVolume.value) / 100);
  };
  effectLabel.append(effectVolume);
  const musicVolume = radio.volumeControl.querySelector("input")!;
  musicVolume.value = String(readVolume("hook-havok.music-volume", 18));
  radio.player.setVolume(Number(musicVolume.value) / 100);
  musicVolume.addEventListener("input", () =>
    preferences.setItem("hook-havok.music-volume", musicVolume.value),
  );
  document.addEventListener("pointerdown", () => effects.unlock());
  document.addEventListener("keydown", () => effects.unlock());
  if (!party)
    el<HTMLAnchorElement>("home").href =
      import.meta.env.BASE_URL + (muted ? "?mute" : "");
  const homeBar = document.createElement("div");
  homeBar.className = "home-bar";
  el("home").before(homeBar);
  if (party) homeBar.append(el("home"));
  else
    homeBar.append(
      createAppPortal({
        document,
        current: "hook-havok",
        base: import.meta.env.BASE_URL,
        search: location.search,
      }).element,
      el("home"),
      social.element(),
    );
  el<HTMLAnchorElement>("study").href = `?showcase=1${muted ? "&mute" : ""}`;
  el("home").textContent = "HOOK HAVOK";
  const gameHeader = homeBar.closest<HTMLElement>("header")!;
  gameHeader.replaceChildren(homeBar);

  return { effects, radio, sound, effectLabel, gameHeader };
}
interface MenuState {
  readonly runtime: SessionRuntime | undefined;
  readonly display: boolean;
  readonly party: boolean;
  clear(): void;
  refreshGuides(): void;
  menuInputChanged(open: boolean): void;
  fresh(): void;
}
interface PersonalOptions {
  touchToggle: HTMLInputElement;
  aimMode: HTMLSelectElement;
  atmosphere: HTMLInputElement;
  controlHelp: HTMLElement;
}
export function mountMenu(
  layout: PlaygroundLayout,
  panel: ReturnType<typeof createTopPanel>,
  options: PersonalOptions,
  game: MenuState,
) {
  const { host, start, status, retry, keyboardMode, followCam } = layout;
  const { radio, sound, effectLabel, gameHeader } = panel;
  const { touchToggle, aimMode, atmosphere, controlHelp } = options;
  const { party, clear, refreshGuides, menuInputChanged } = game;
  const optionsPanel = document.createElement("section");
  optionsPanel.className = "personal-controls";
  optionsPanel.append(radio.volumeControl, effectLabel);
  for (const field of [
    keyboardMode,
    touchToggle,
    aimMode,
    atmosphere,
    followCam,
  ])
    optionsPanel.append(field.closest("label")!);
  optionsPanel.append(controlHelp);
  const playerOptions = () => optionsPanel;
  const matchShell = createMatchShell({
    party: !!party,
    playerName: () => social.playerName(undefined) ?? undefined,
    leave: () => el<HTMLButtonElement>("leave-room").click(),
    start() {
      const restart = el<HTMLButtonElement>("restart-room");
      if (restart.disabled) return false;
      restart.click();
      return true;
    },
    onOpenChange(open) {
      clear();
      refreshGuides();
      if (open || !game.runtime) return;
      // The arena was laid out behind the room: it measures itself again, and takes the keys.
      window.dispatchEvent(new Event("resize"));
      if (!game.display) host.focus({ preventScroll: true });
    },
    friends: social.friends,
    join(name, slot) {
      el<HTMLInputElement>("keeper-name").value = name;
      game.runtime?.command({
        type: "join",
        name: social.playerName(name) || name,
        slot,
      });
    },
    addAI(slot) {
      game.runtime?.command({ type: "bot", action: "add", slot });
    },
  });
  const knockoutFeed = createKnockoutFeed(document.querySelector(".stage")!);

  const menu = createGameMenu({
    controls: HOOK_CONTROLS,
    touchControls: HOOK_TOUCH_CONTROLS,
    goal: HOOK_GOAL,
    onLobby() {
      matchShell.open(true);
    },
    onLeave: () => el<HTMLButtonElement>("leave-room").click(),
    onOpenChange: menuInputChanged,
  });
  const roundControls = createRoundControls({
    controls: HOOK_CONTROLS,
    touchControls: HOOK_TOUCH_CONTROLS,
    goal: HOOK_GOAL,
  });
  document.querySelector("header")!.append(menu.element);
  document.querySelector("main")!.append(roundControls.element);
  menu.update({ canLobby: false, canLeave: false, touch: touchToggle.checked });
  createTopBar({
    element: gameHeader,
    onOpenChange: menuInputChanged,
    brand: el("home"),
    music: false,
    gameId: "hook-havok",
    sound,
    playerOptions,
    radioControls: radio.element,
  });
  const entrance = party
    ? undefined
    : createEntrance({
        sound,
        main: document.querySelector("main")!,
        start,
        status,
        retry,
        name: el<HTMLInputElement>("keeper-name"),
        code: el<HTMLInputElement>("room-code"),
        join: el<HTMLButtonElement>("join-room"),
        radio: radio.element,
        atmosphere,
        playerOptions,

        fresh: game.fresh,
      });

  return { matchShell, knockoutFeed, menu, roundControls, entrance };
}
