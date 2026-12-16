import { registerPlaytestInput } from "fuse-ui/playtest-input";
import { FIRE } from "../engine/index.js";
import type { FlightRoom } from "./room.js";
import type { FlightUI } from "./room-ui.js";

export function installKeys(host: FlightRoom, ui: FlightUI) {
  const { access, sfx } = host;
  const { menu, modalOpen, canvas, controls } = ui;
  // Keys: while this device flies, ours are swallowed so Space never scrolls or presses a focused button; otherwise a
  // focused button, field or select keeps its own keys (REMATCH, TAKE OFF and the name form work from the keyboard).
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !access.model?.flying);
  const captured = new Set<string>();
  document.addEventListener("keydown", (event) => {
    sfx.resume();
    if (
      menu.isOpen() ||
      modalOpen() ||
      typing(event.target) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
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
    cancel: () => controls.clear(),
  });
  window.addEventListener("blur", () => controls.clear());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) controls.clear();
  });
  document.addEventListener("pointerdown", () => sfx.resume(), {
    passive: true,
  });
  canvas.addEventListener("pointerdown", (event) => {
    if (menu.isOpen() || modalOpen()) return;
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    controls.hold("mouse", FIRE);
  });
  const mouseUp = () => controls.hold("mouse", 0);
  canvas.addEventListener("pointerup", mouseUp);
  canvas.addEventListener("lostpointercapture", mouseUp);
  return { captured, stopPlaytestInput };
}
