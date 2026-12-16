import { createPlayScreen, elementsFor } from "fuse-ui";
import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import { Controls, keyboardButton, gameplayKey } from "./controls.js";
import type { ScreenOptions, ScreenState } from "./screen-options.js";
import type { Screen } from "./screen-elements.js";

interface InputSurface {
  controls: Controls;
  document: Document;
  signal: AbortSignal;
}
function bindPads(
  { controls, document, signal }: InputSurface,
  controlsRow: HTMLElement,
) {
  const el = elementsFor(document);
  for (const [action, label] of [
    ["left", "↶ LEFT"],
    ["inward", "IN ↓"],
    ["launch", "LAUNCH"],
    ["outward", "OUT ↑"],
    ["right", "RIGHT ↷"],
  ] as const) {
    const button = el("button", label, `pad ${action}`);
    button.dataset.action = action;
    button.addEventListener(
      "pointerdown",
      (e) => {
        if (playtestInputBlocked(document)) return;
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        controls.press(`pointer-${e.pointerId}`, action);
        button.classList.add("pressed");
      },
      { signal },
    );
    const release = (e: PointerEvent) => {
      controls.release(`pointer-${e.pointerId}`);
      button.classList.remove("pressed");
    };
    button.addEventListener("pointerup", release, { signal });
    button.addEventListener("pointercancel", release, { signal });
    button.addEventListener("lostpointercapture", release, { signal });
    controlsRow.append(button);
  }
}
function bindKeys(
  { controls, document, signal }: InputSurface,
  state: ScreenState,
) {
  document.addEventListener(
    "keydown",
    (e) => {
      const target =
        e.target && "closest" in e.target
          ? (e.target as HTMLElement)
          : undefined;
      const action = gameplayKey(
        e.code,
        !!(
          target?.isContentEditable ||
          target?.closest("input, textarea, select")
        ),
        !!target?.closest("button, a"),
      );
      if (
        !action ||
        e.repeat ||
        !state.playing ||
        playtestInputBlocked(document)
      )
        return;
      e.preventDefault();
      controls.press(e.code, action);
    },
    { signal },
  );
  document.addEventListener(
    "keyup",
    (e) => {
      if (keyboardButton(e.code)) {
        controls.release(e.code);
      }
    },
    { signal },
  );
}
export function bindControls(
  root: HTMLElement,
  options: ScreenOptions,
  state: ScreenState,
  { screen, signal }: { screen: Screen; signal: AbortSignal },
) {
  const document = root.ownerDocument;
  const { top, layout, controlsRow } = screen;
  const { audio } = options;
  const controls = new Controls((steer, radial, launch) => {
    audio.unlock();
    state.runtime?.input(steer, radial, launch);
  });
  const input = { controls, document, signal };
  bindPads(input, controlsRow);
  const cancel = () => {
    controls.cancel();
    state.runtime?.cancel();
    controlsRow
      .querySelectorAll(".pressed")
      .forEach((b) => b.classList.remove("pressed"));
  };
  // A phone's live round is the whole screen: the square arena with the scores and the pads floating around it.
  const playScreen = createPlayScreen({ stage: layout, onChange: cancel });
  root.tabIndex = -1;
  options.attachHeader?.(top, (open) => {
    if (open) cancel();
    else if (
      state.playing &&
      top.contains(document.activeElement) &&
      !document.querySelector("dialog[open]")
    )
      root.focus({ preventScroll: true });
  });
  bindKeys(input, state);
  const stopPlaytestInput = registerPlaytestInput(document, { cancel });
  options.events.addEventListener("blur", cancel, { signal });
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) cancel();
    },
    { signal },
  );

  return { playScreen, stopPlaytestInput, cancel };
}
