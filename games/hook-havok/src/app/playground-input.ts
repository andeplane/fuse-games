import { createModalInputGate } from "fuse-ui/modal-input";
import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";

import { bindMouse, bindKeys } from "./desktop-input.js";
import { createPlayScreen } from "fuse-ui";
import { NEUTRAL, type Input } from "../engine/world.js";
import type { HookRuntime } from "../online/runtime.js";
import type { WorldView } from "../engine/view.js";
import type { ShowcaseHandle } from "../render/scene.js";
import { createTouchControls, type TouchControls } from "./touch-controls.js";
import { bombDirection, touchAim, type TouchState } from "./touch-input.js";
import { ButtonMerge, touchInput } from "./input-merge.js";
import { KeyboardInput } from "./keyboard-input.js";
import { assistAim } from "./aim-assist.js";

import type { Store } from "./session.js";
import { el, type PlaygroundLayout } from "./playground-layout.js";
interface PlayState {
  readonly runtime: HookRuntime | undefined;
  readonly scene: ShowcaseHandle | undefined;
  readonly latest: WorldView;
  readonly display: boolean;
  readonly selfId: string;
  readonly graphicsReady: boolean;
  readonly shared: boolean;
  menuOpen(): boolean;
  refreshGuides(): void;
}
type ModalGate = ReturnType<typeof createModalInputGate>;
function configureScreen(game: PlayState, clear: () => void) {
  // A phone's live round is the whole screen: the 16:9 belfry is drawn turned when the phone is upright, with the pads
  // over its lower corners and the scoreboard over its sky.
  const playSurface = document.querySelector<HTMLElement>(".play-surface")!;
  const playScreen = createPlayScreen({
    stage: playSurface,
    wide: true,
    onChange(mode) {
      clear();
      game.scene?.resizeViewport();
      const hud = document.getElementById("match-hud");
      if (!hud) return;
      if (mode === "off") playSurface.before(hud);
      else playSurface.prepend(hud);
    },
  });
  const modalInput = createModalInputGate({
    isOpen: () =>
      playtestInputBlocked(document) ||
      !!document.querySelector("dialog[open]"),
    observe: (change) => {
      const observer = new MutationObserver(change);
      observer.observe(document.body, {
        attributes: true,
        subtree: true,
        attributeFilter: ["open"],
      });
      return () => observer.disconnect();
    },
    cancel: clear,
  });
  const stopPlaytestInput = registerPlaytestInput(document, { cancel: clear });

  return { playScreen, modalInput, stopPlaytestInput };
}
function configureTouch({
  preferences,
  query,
  status,
  touchToggle,
  touchDeck,
  touch,
  clear,
  game,
  modalInput,
}: {
  preferences: Store;
  query: URLSearchParams;
  status: HTMLElement;
  touchToggle: HTMLInputElement;
  touchDeck: HTMLElement;
  touch: TouchControls;
  clear(): void;
  game: PlayState;
  modalInput: ModalGate;
}) {
  const aimLabel = el("aim-label");
  function touchLayout() {
    clear();
    const enabled = touchToggle.checked;
    document.body.classList.toggle("touch-trial", enabled);
    touchDeck.hidden = !enabled;
    aimLabel.hidden = !enabled;
    el("touch-help").hidden = !enabled;
    touch?.enable(
      enabled &&
        !modalInput.blocked() &&
        status.dataset.state === "playing" &&
        (!game.graphicsReady || !game.menuOpen()),
    );
    game.refreshGuides();
  }
  const savedTouch = preferences.getItem("hook-havok.touch");
  touchToggle.checked =
    (game.shared && !game.display) ||
    query.has("touch") ||
    (savedTouch === null
      ? matchMedia("(any-pointer: coarse)").matches
      : savedTouch === "on");
  touchToggle.onchange = () => {
    preferences.setItem("hook-havok.touch", touchToggle.checked ? "on" : "off");
    touchLayout();
  };
  const aimMode = el<HTMLSelectElement>("aim-mode");
  aimMode.value =
    preferences.getItem("hook-havok.aim") === "free" ? "free" : "eight";
  touch?.mode(aimMode.value === "free" ? "free" : "eight");
  aimMode.onchange = (event) => {
    preferences.setItem("hook-havok.aim", aimMode.value);
    clear();
    touch?.mode(
      (event.target as HTMLSelectElement).value === "free" ? "free" : "eight",
    );
  };
  touchLayout();
  // Not on resize: a phone's URL bar and rotation resize mid-charge, and a
  // clear would throw the bomb.

  return aimMode;
}
function bindBombIndicator(bombButton: HTMLElement, game: PlayState) {
  /** The bomb button dims while recharging and hides when bombs are off. */
  function paintBombButton(view: WorldView) {
    const local = view.keepers.find((k) => k.id === game.selfId),
      off = view.bombMode === "off",
      ready = String(!!local && !local.cooldown);
    const control = bombButton.closest<HTMLElement>(".bomb-control")!;
    if (control.hidden !== off) control.hidden = off;
    if (bombButton.dataset.ready !== ready) bombButton.dataset.ready = ready;
  }

  return paintBombButton;
}
/** Where a bomb released now would be aimed; drives the local arc preview only. */
function previewAim({
  game,
  keyboard,
  touchDeck,
  touchState,
  chest,
  sampleKeyboard,
  input,
}: {
  game: PlayState;
  keyboard: KeyboardInput;
  touchDeck: HTMLElement;
  touchState: TouchState | undefined;
  chest: () => number;
  sampleKeyboard: () => ReturnType<KeyboardInput["sample"]>;
  input: Input;
}): { x: number; y: number } | undefined {
  if (game.display) return;
  if (touchDeck.dataset.active === "true" && touchState) {
    const aim = touchAim(
      game.latest.x,
      chest(),
      bombDirection(touchState, game.latest.facing),
      game.latest.size,
    );
    return { x: aim.aimX, y: aim.aimY };
  }
  if (keyboard.mode === "keyboard" && keyboard.aimSource === "keys") {
    const sampled = sampleKeyboard();
    if (sampled.aimX !== undefined && sampled.aimY !== undefined)
      return { x: sampled.aimX, y: sampled.aimY };
  }
  return { x: input.aimX, y: input.aimY };
}

export function bindPlayerInput(
  layout: PlaygroundLayout,
  preferences: Store,
  query: URLSearchParams,
  game: PlayState,
) {
  const { keyboardMode, host, status } = layout;
  let input: Input = { ...NEUTRAL };
  let touch: TouchControls | undefined;
  let mousePointer: number | undefined;
  const buttons = new ButtonMerge();
  let touchState: TouchState | undefined;
  const keyboard = new KeyboardInput();
  keyboardMode.value =
    preferences.getItem("hook-havok.controls") === "mouse"
      ? "mouse"
      : "keyboard";
  keyboard.mode = keyboardMode.value === "mouse" ? "mouse" : "keyboard";
  host.dataset.controls = keyboard.mode;
  const chest = () => game.latest.feet - game.latest.body.height * 0.6;
  const sampleKeyboard = () =>
    keyboard.sample(
      game.latest.x,
      chest(),
      (dx, dy) =>
        assistAim(
          game.latest.platforms,
          game.latest.x,
          chest(),
          dx,
          dy,
          game.latest.range,
        ),
      performance.now(),
    );
  /** Merges keyboard intent; J or a left click holds the hook, K or a right click the bomb. */
  function sampleKeys() {
    const sampled = sampleKeyboard();
    Object.assign(input, sampled);
    Object.assign(
      input,
      buttons.keys(sampled.fire ?? false, sampled.bomb ?? false),
    );
  }
  const preview = {
    game,
    keyboard,
    get touchDeck() {
      return touchDeck;
    },
    get touchState() {
      return touchState;
    },
    chest,
    sampleKeyboard,
    get input() {
      return input;
    },
  };
  const bombAim = () => previewAim(preview);
  /**
   * Cancels everything held through the logged lifecycle edge. Preserve the
   * current aim (keys, touch or the mouse's last position) without throwing
   * the discarded charge; ordinary button releases still throw.
   */
  function clear() {
    const aim = bombAim() ?? { x: input.aimX, y: input.aimY };
    const captured = mousePointer;
    mousePointer = undefined;
    buttons.clear();
    if (captured !== undefined && host.hasPointerCapture(captured))
      host.releasePointerCapture(captured);
    touch?.clear();
    keyboard.clear();
    input = { ...NEUTRAL, aimX: aim.x, aimY: aim.y };
    const tick = game.runtime?.clear(input);
    if (tick !== undefined) {
      host.dataset.inputTick = String(tick);
      host.dataset.inputBomb = "false";
      host.dataset.inputCancelled = "true";
    }
  }
  function send() {
    if (modalInput.blocked()) return;
    const tick = game.runtime?.input(input);
    if (tick !== undefined) {
      host.dataset.inputTick = String(tick);
      host.dataset.inputBomb = String(input.bomb);
      host.dataset.inputCancelled = String(input.cancelBomb);
    }
  }
  const touchToggle = el<HTMLInputElement>("touch-toggle"),
    touchDeck = el("touch-deck"),
    bombButton = touchDeck.querySelector<HTMLElement>('[data-pad="bomb"]')!;
  const paintBombButton = bindBombIndicator(bombButton, game);
  touch = createTouchControls(
    touchDeck,
    (state, cancelled) => {
      if (cancelled) {
        clear();
        return;
      }
      touchState = state;
      input = touchInput(input, state, {
        x: game.latest.x,
        y: chest(),
        facing: game.latest.facing,
        size: game.latest.size,
      });
      send();
    },
    clear,
  );
  const { playScreen, modalInput, stopPlaytestInput } = configureScreen(
    game,
    clear,
  );
  const aimMode = configureTouch({
    preferences,
    query,
    status,
    touchToggle,
    touchDeck,
    touch,
    clear,
    game,
    modalInput,
  });
  function bindDesktop() {
    const state = {
      get input() {
        return input;
      },
      get mousePointer() {
        return mousePointer;
      },
      set mousePointer(id: number | undefined) {
        mousePointer = id;
      },
    };
    const base = { host, game, keyboard, touchDeck, modalInput, clear, send };
    bindKeys(base, sampleKeys);
    bindMouse(base, buttons, state);
    host.addEventListener("blur", clear);
    window.addEventListener("blur", clear);
  }
  function resetExercise() {
    game.scene?.resetFeedback();
    clear();
    input.reset = true;
    send();
    input.reset = false;
    send();
    host.focus();
  }

  return {
    clear,
    bombAim,
    touch,
    keyboard,
    touchToggle,
    aimMode,
    paintBombButton,
    playScreen,
    modalInput,
    stopPlaytestInput,
    bindDesktop,
    resetExercise,
  };
}
