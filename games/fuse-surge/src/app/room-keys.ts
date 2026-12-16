import { installRoomLifecycle } from "fuse-network-fe";
import { parseSettings, type Settings } from "../online/game.js";
import { nextLook } from "../render/looks.js";
import type { GameRoom } from "./game-room.js";
import { debug, setLook, look } from "./page-services.js";

export function installRoomKeys(game: GameRoom) {
  if (debug)
    Object.assign(window, {
      fuseSurge: {
        /** The newest frame the room showed this page. */
        view: () => game.events.lastFrame,
        /** Asks the room for other settings (the host, in the lobby); any value the rules allow, listed or not. */
        set(patch: Partial<Settings>) {
          const next = parseSettings({ ...game.lobby.settings, ...patch });
          if (next)
            game.network.runtime.command({ type: "settings", settings: next });
          return next;
        },
      },
    });
  installRoomLifecycle(window, {
    stop: () => game.network.runtime.stop(),
    destroy: () => {
      game.page.menu.dispose();
      game.picture.releaseLook();
      game.picture.scene.destroy();
    },
    reload: () => location.reload(),
  });
  window.addEventListener("resize", () => game.picture.scene.resize());

  // Keys: while this device plays, ours are swallowed so Space never scrolls or presses a focused button.
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !game.picture.model?.riding);
  const captured = new Set<string>();
  document.addEventListener("keydown", (event) => {
    if (
      event.code === "KeyL" &&
      !event.repeat &&
      !game.page.menu.isOpen() &&
      !(event.target instanceof HTMLInputElement) &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey
    )
      setLook(nextLook(look));
    if (
      game.page.menu.isOpen() ||
      typing(event.target) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      // Only play swallows keys: in the lobby Space and the arrows scroll and press as usual.
      !game.picture.model?.riding
    )
      return;
    if (game.page.controls.press(event.code)) {
      captured.add(event.code);
      event.preventDefault();
    }
  });
  document.addEventListener("keyup", (event) => {
    game.page.controls.release(event.code);
    if (captured.delete(event.code)) event.preventDefault();
  });
  window.addEventListener("blur", () => {
    game.page.letGoAll();
    game.picture.gamepads.letGo();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      game.page.letGoAll();
      game.picture.gamepads.letGo();
    }
  });
}
