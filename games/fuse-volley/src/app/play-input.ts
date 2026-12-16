import { localPoint, el } from "fuse-ui";
import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import { JUMP } from "../engine/index.js";
import {
  type HeldControls,
  PadSet,
  bindButton,
  bindRocker,
  type PadSurface,
} from "./controls.js";

/** A real element as a pad. */
function surface(node: HTMLElement): PadSurface {
  node.addEventListener("contextmenu", (event) => event.preventDefault());
  return {
    on(kind, listener) {
      const types =
        kind === "down"
          ? ["pointerdown"]
          : kind === "move"
            ? ["pointermove"]
            : ["pointerup", "pointercancel", "lostpointercapture"];
      for (const type of types)
        node.addEventListener(type, (event) => {
          if (kind === "down" && playtestInputBlocked(document)) return;
          const pointer = event as PointerEvent,
            at = localPoint(node, pointer.clientX, pointer.clientY);
          // Along the pad's own axes: the court is drawn turned on an upright phone.
          listener({
            pointerId: pointer.pointerId,
            clientX: at.x,
            clientY: at.y,
            preventDefault: () => pointer.preventDefault(),
          });
        });
    },
    capture: (pointerId) => node.setPointerCapture(pointerId),
    box() {
      const { width, height } = localPoint(node, 0, 0);
      return { left: 0, top: 0, width, height };
    },
    show({ held, way }) {
      node.classList.toggle("held", held);
      node.dataset.way = way < 0 ? "left" : way > 0 ? "right" : "";
    },
  };
}
// A rocker and a jump button, twice: under a phone's own court, and filling the phone for a shared screen.
export function pads(className: string, controls: HeldControls) {
  const row = el("div", "", className),
    rocker = el("div", "", "fv-rocker"),
    jump = el("div", "JUMP", "fv-jump");
  rocker.append(
    el("i", "◀", "fv-rocker-left"),
    el("i", "▶", "fv-rocker-right"),
  );
  rocker.setAttribute("role", "application");
  rocker.setAttribute("aria-label", "Run: slide your thumb left or right");
  jump.setAttribute("role", "button");
  jump.setAttribute("aria-label", "Jump");
  row.append(rocker, jump);
  const set = new PadSet(controls);
  set.add(
    bindRocker(surface(rocker), (bits) =>
      controls.hold(`${className}:rocker`, bits),
    ),
  );
  set.add(
    bindButton(surface(jump), JUMP, (bits) =>
      controls.hold(`${className}:jump`, bits),
    ),
  );
  return { row, set };
}
export function bindKeys(
  controls: HeldControls,
  captured: Set<string>,
  menuOpen: () => boolean,
  modalOpen: () => boolean,
  riding: () => boolean,
  release: () => void,
) {
  // Keys: while this device plays, ours are swallowed so Space never scrolls or presses a focused button.
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !riding());
  document.addEventListener("keydown", (event) => {
    if (
      menuOpen() ||
      modalOpen() ||
      typing(event.target) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      // Only play swallows keys: in the lobby Space and the arrows scroll and press as usual.
      !riding()
    )
      return;
    // A repeat presses nothing new, but a held game key must stay swallowed
    // or the page scrolls and a focused button fires under the player.
    if (event.repeat) {
      if (captured.has(event.code)) event.preventDefault();
      return;
    }
    if (controls.press(event.code)) {
      captured.add(event.code);
      event.preventDefault();
    }
  });
  document.addEventListener("keyup", (event) => {
    controls.release(event.code);
    if (captured.delete(event.code)) event.preventDefault();
  });
  const stopPlaytestInput = registerPlaytestInput(document, {
    cancel: release,
  });
  window.addEventListener("blur", release);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) release();
  });
  return stopPlaytestInput;
}
