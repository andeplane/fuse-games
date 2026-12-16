import { registerPlaytestInput } from "fuse-ui/playtest-input";
import type { RoomPage } from "./room-page.js";
import type { createScreens } from "./room-screens.js";

export function listenForKeys(
  page: RoomPage,
  { audio, menu, modalOpen, letGo }: ReturnType<typeof createScreens>,
) {
  const { controls } = page;
  // Keys: while this device plays a hero, a focused button does not take ours (they steer the hero, and arrows never
  // scroll); otherwise a focused button or field keeps its own keys (START and the name form work from the keyboard).
  // What counts as ours, and what lets go of them, is `HeldControls`'s. Losing focus or the page lets go of every
  // key, pad and button, the d-pad's thumb included.
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLButtonElement && !page.model?.playing);
  document.addEventListener("keydown", (event) => {
    if (event.repeat) {
      if (controls.holds(event.code)) event.preventDefault();
      return;
    }
    if (
      controls.down(event, menu.isOpen() || modalOpen() || typing(event.target))
    )
      event.preventDefault();
  });
  document.addEventListener("keyup", (event) => {
    if (controls.up(event.code)) event.preventDefault();
  });
  const stopPlaytestInput = registerPlaytestInput(document, { cancel: letGo });
  window.addEventListener("blur", letGo);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) letGo();
    audio.hide(document.hidden);
  });
  return stopPlaytestInput;
}
