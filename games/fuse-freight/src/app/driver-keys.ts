import { registerPlaytestInput } from "fuse-ui/playtest-input";
import type { GameRoom } from "./depot-room.js";

export function createDriverKeys(game: GameRoom) {
  // Keys: while this device drives, ours are swallowed so arrows never scroll or move a focused control; otherwise a
  // focused button, field or select keeps its own keys (REMATCH, START and the name form work from the keyboard).
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !game.camera.model?.driving);
  const captured = new Set<string>();
  document.addEventListener("keydown", (event) => {
    if (
      game.bar.menu.isOpen() ||
      game.bar.modalOpen() ||
      game.bar.lobbyConfirm.open ||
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
    if (game.input.controls.press(event.code)) {
      captured.add(event.code);
      event.preventDefault();
    }
  });
  document.addEventListener("keyup", (event) => {
    game.input.controls.release(event.code);
    if (captured.delete(event.code)) event.preventDefault();
  });
  // Letting go of everything also unlights the pads, whose pointerup may never come.
  const releaseAll = () => {
    game.input.controls.clear();
    for (const pad of document.querySelectorAll(".ff-pad.held"))
      pad.classList.remove("held");
  };
  const stopPlaytestInput = registerPlaytestInput(document, {
    cancel: releaseAll,
  });
  window.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAll();
  });

  return { releaseAll, captured, stopPlaytestInput };
}
