import { createPlayScreen } from "fuse-ui";
import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import { button, el } from "fuse-ui";
import { UP, DOWN, LEFT, RIGHT, VACUUM, PULSE } from "../engine/world.js";
import { createModalInputGate } from "fuse-ui/modal-input";
import type { Page } from "./page.js";

export function installControls(
  page: Page,
  c: HTMLCanvasElement,
  play: HTMLElement,
  pad: HTMLElement,
) {
  const { audio, liveRoom } = page;
  const dirs = el("div", "", "directions"),
    abilities = el("div", "", "abilities");
  pad.append(dirs, abilities);
  const sources = new Map<string, number>();
  let bits = 0;
  const update = () => {
    if (modalInput.blocked()) return;
    bits = [...sources.values()].reduce((a, b) => a | b, 0);
    liveRoom.runtime?.input(bits);
  };
  const clear = () => {
    sources.clear();
    bits = 0;
    liveRoom.runtime?.cancel();
  };
  // A phone's live shift is the whole screen; the wide cemetery is drawn turned when the phone is upright.
  const playScreen = createPlayScreen({
    stage: play,
    wide: true,
    onChange: clear,
  });
  const modalInput = createModalInputGate({
    isOpen: () =>
      playtestInputBlocked(document) ||
      Boolean(document.querySelector("dialog[open]")),
    observe(change) {
      const observer = new MutationObserver(change);
      observer.observe(document.body, {
        attributes: true,
        attributeFilter: ["open"],
        subtree: true,
      });
      return () => observer.disconnect();
    },
    cancel: clear,
  });
  const hold = (
    label: string,
    bit: number,
    parent: HTMLElement,
    cls: string,
  ) => {
    const b = button(label, cls);
    b.setAttribute("aria-label", label);
    b.onpointerdown = (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      sources.set(`p${e.pointerId}`, bit);
      update();
    };
    const release = (e: PointerEvent) => {
      sources.delete(`p${e.pointerId}`);
      update();
    };
    b.onpointerup = release;
    b.onpointercancel = clear;
    b.onlostpointercapture = (e) => {
      if (sources.has(`p${e.pointerId}`)) clear();
    };
    parent.append(b);
    return b;
  };
  hold("↑", UP, dirs, "up");
  hold("←", LEFT, dirs, "left");
  hold("↓", DOWN, dirs, "down");
  hold("→", RIGHT, dirs, "right");
  hold("VACUUM", VACUUM, abilities, "vacuum");
  const pulse = hold("AIR PULSE", PULSE, abilities, "pulse");
  const keysMap: Record<string, number> = {
    w: UP,
    arrowup: UP,
    s: DOWN,
    arrowdown: DOWN,
    a: LEFT,
    arrowleft: LEFT,
    d: RIGHT,
    arrowright: RIGHT,
    j: VACUUM,
    k: PULSE,
    " ": PULSE,
  };
  document.addEventListener("keydown", (e) => {
    if (modalInput.blocked() || e.repeat) return;
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      (e.target instanceof HTMLButtonElement && e.key === " ")
    )
      return;
    const b = keysMap[e.key.toLowerCase()];
    if (b) {
      e.preventDefault();
      sources.set(e.key.toLowerCase(), b);
      update();
    }
  });
  document.addEventListener("keyup", (e) => {
    sources.delete(e.key.toLowerCase());
    update();
  });
  const stopPlaytestInput = registerPlaytestInput(document, { cancel: clear });
  window.addEventListener("pagehide", stopPlaytestInput, { once: true });
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", () => {
    clear();
    audio.visibility(document.hidden);
  });
  c.onpointerdown = (e) => {
    if (modalInput.blocked()) return;
    if (e.button !== 0) return;
    c.setPointerCapture(e.pointerId);
    sources.set(`p${e.pointerId}`, VACUUM);
    update();
  };
  c.onpointerup =
    c.onpointercancel =
    c.onlostpointercapture =
      (e) => {
        sources.delete(`p${e.pointerId}`);
        update();
      };
  return { clear, playScreen, modalInput, stopPlaytestInput, pulse };
}
export type Controls = ReturnType<typeof installControls>;
