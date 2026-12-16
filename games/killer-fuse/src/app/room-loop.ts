import { registerPlaytestInput } from "fuse-ui/playtest-input";
import { installRoomLifecycle } from "fuse-network-fe";
import { gameKey, readPads, releaseWhenAway, watchPads } from "./controls.js";
import { MUSIC_UNLOCK_EVENTS } from "./music.js";
import type { GameRoom } from "./room.js";

export function createRoomLoop(game: GameRoom) {
  let frameRequest = 0;
  const loop = () => {
    frameRequest = requestAnimationFrame(loop);
    if (!game.menu.actions.isOpen() && !game.sound.modalOpen())
      game.input.pads.poll(readPads(navigator));
    game.input.controls.pulse();
    game.network.runtime.flush();
    game.layout.driver.draw();
  };
  // The page's own listeners, taken off together when the room is destroyed.
  const listeners = new AbortController(),
    signal = listeners.signal;
  installRoomLifecycle(window, {
    stop: () => game.network.runtime.stop(),
    destroy: () => {
      cancelAnimationFrame(frameRequest);
      listeners.abort();
      game.layout.driver.close();
      game.sound.music.destroy();
      game.menu.actions.dispose();
      game.layout.roomLayout.dispose();
    },
    reload: () => location.reload(),
  });
  installKeyboard(game, signal);
  // A hidden tab lets go too: a phone that switches app or locks fires no `blur`, and held keys would stay logged.
  const stopPlaytestInput = registerPlaytestInput(document, {
    cancel: () => {
      game.input.keyboard.clear();
      game.input.pads.cancel();
      game.input.controls.release();
    },
  });
  signal.addEventListener("abort", stopPlaytestInput, { once: true });
  signal.addEventListener("abort", () => game.layout.playScreen.destroy(), {
    once: true,
  });
  releaseWhenAway(
    window,
    document,
    () => {
      game.input.keyboard.clear();
      game.input.pads.release();
      game.input.controls.release();
    },
    { signal },
  );
  // A pad unplugged mid-match lets go the moment the browser says so, whether or not the loop is polling.
  watchPads(window, game.input.pads, { signal });
  // The music waits for the browser's autoplay unlock, which is any press: key, pointer, finger or gamepad button
  // (`gamepadconnected` is the first press a pad sends). The arena's effects listen for the same on their own.
  for (const name of MUSIC_UNLOCK_EVENTS)
    window.addEventListener(name, () => game.sound.music.unlock(), { signal });
  window.addEventListener("resize", () => game.layout.driver.resize(), {
    signal,
  });
  game.network.runtime.start();
  frameRequest = requestAnimationFrame(loop);
}

function installKeyboard(game: GameRoom, signal: AbortSignal) {
  // The keys play only while a game is on: in the lobby and on the result, Space presses the focused button.
  const inGame = () =>
    (game.layout.main.dataset.stage === "running" ||
      game.layout.main.dataset.stage === "between") &&
    !game.menu.actions.isOpen() &&
    !game.sound.modalOpen();
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.target instanceof HTMLInputElement || !inGame()) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (!gameKey(event.code)) return;
      event.preventDefault();
      if (!event.repeat) game.input.keyboard.press(event.code);
    },
    { signal },
  );
  document.addEventListener(
    "keyup",
    (event) => game.input.keyboard.lift(event.code),
    {
      signal,
    },
  );
}
