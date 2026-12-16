import { registerPlaytestInput } from "fuse-ui/playtest-input";
import { installRoomLifecycle } from "fuse-network-fe";
import type { GameRoom } from "./game-room.js";

export function createRoomKeys(game: GameRoom) {
  installRoomLifecycle(window, {
    stop: () => game.network.runtime.stop(),
    destroy: () => {
      stopPlaytestInput();
      game.page.menu.dispose();
      game.picture.scene.destroy();
    },
    reload: () => location.reload(),
  });

  // Keys: while this device rides, ours are swallowed so Space never scrolls or presses a focused button; otherwise
  // a focused button or field keeps its own keys (REMATCH, START MATCH and the name form work from the keyboard).
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !game.picture.model?.riding);
  const captured = new Set<string>();
  document.addEventListener("keydown", (event) => {
    if (
      game.page.menu.isOpen() ||
      game.page.modalOpen() ||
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
    if (game.page.controls.press(event.code)) {
      captured.add(event.code);
      event.preventDefault();
    }
  });
  document.addEventListener("keyup", (event) => {
    game.page.controls.release(event.code);
    if (captured.delete(event.code)) event.preventDefault();
  });
  const stopPlaytestInput = registerPlaytestInput(document, {
    cancel: () => game.page.controls.clear(),
  });
  window.addEventListener("blur", () => game.page.controls.clear());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) game.page.controls.clear();
  });

  return { captured };
}
