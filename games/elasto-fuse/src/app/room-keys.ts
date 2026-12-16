import { GamepadInput } from "fuse-ui/gamepad";
import { registerPlaytestInput } from "fuse-ui/playtest-input";
import type { LiveRoom } from "./room.js";
import type { RoomUI } from "./room-ui.js";

function handleResultKey(host: LiveRoom, ui: RoomUI, event: KeyboardEvent) {
  const { access } = host;
  const { page } = host;
  const { party } = page;
  const { rematch, mainAction } = ui;
  const onButton = event.target instanceof HTMLButtonElement;
  // A result that offers another go takes Enter as its main button and R as a retry, without the mouse.
  // The results screen focuses its main button, so R must work from a button; Enter there is the button's own.
  if (
    !party &&
    !access.model?.riding &&
    access.model?.result?.host &&
    !event.repeat &&
    (event.code === "KeyR" || (event.code === "Enter" && !onButton))
  ) {
    event.preventDefault();
    if (event.code === "KeyR") rematch();
    else mainAction();
    return true;
  }
  return false;
}

export function installRoomKeys(
  host: LiveRoom,
  ui: RoomUI,
  gamepads: GamepadInput,
) {
  const { access } = host;
  const { controls, menu, modalOpen, letGoAll, stage } = ui;
  // Keys: while this device rides, ours are swallowed so Space never scrolls or presses a focused button.
  const field = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement;
  const captured = new Set<string>();

  document.addEventListener("keydown", (event) => {
    if (
      menu.isOpen() ||
      modalOpen() ||
      field(event.target) ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey
    )
      return;
    if (handleResultKey(host, ui, event)) return;
    // Only a race swallows keys: in the lobby Space and the arrows scroll and press as usual.
    if (!access.model?.riding) return;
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
    cancel: () => {
      letGoAll();
      gamepads.letGo();
    },
  });
  window.addEventListener("blur", () => {
    letGoAll();
    gamepads.letGo();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      letGoAll();
      gamepads.letGo();
    }
  });
  // A pinch or a double tap must never zoom the race away from under the thumbs.
  for (const type of ["gesturestart", "gesturechange", "dblclick"])
    stage.addEventListener(type, (event) => event.preventDefault());
  return { stopPlaytestInput, captured };
}
