import { localPoint } from "fuse-ui";
import type { Input } from "../engine/world.js";
import type { WorldView } from "../engine/view.js";
import type { ShowcaseHandle } from "../render/scene.js";
import { ButtonMerge, mouseAims } from "./input-merge.js";
import type { KeyboardInput } from "./keyboard-input.js";
interface PlayState {
  readonly latest: WorldView;
  readonly scene: ShowcaseHandle | undefined;
  menuOpen(): boolean;
}
interface DesktopBinding {
  host: HTMLElement;
  game: PlayState;
  keyboard: KeyboardInput;
  touchDeck: HTMLElement;
  modalInput: { blocked(): boolean };
  clear(): void;
  send(): void;
}
export function bindKeys(
  { host, game, keyboard, touchDeck, modalInput, clear, send }: DesktopBinding,
  sampleKeys: () => void,
) {
  host.addEventListener("keydown", (e) => {
    if (game.menuOpen() || modalInput.blocked()) return;
    if (!keyboard.accepts(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    if (touchDeck.dataset.active === "true") clear();
    keyboard.key(e.code, true, performance.now());
    sampleKeys();
    send();
  });
  host.addEventListener("keyup", (e) => {
    if (!keyboard.accepts(e.code)) return;
    keyboard.key(e.code, false, performance.now());
    if (touchDeck.dataset.active === "true") return;
    sampleKeys();
    send();
  });
}
function aimPointer(
  e: PointerEvent,
  host: HTMLElement,
  game: PlayState,
  input: Input,
) {
  const canvas = host.querySelector("canvas");
  if (!canvas) return;
  // Along the arena's own axes: a phone's play screen draws it turned when the phone is upright.
  const box = localPoint(canvas, e.clientX, e.clientY);
  // Through the camera: a larger arena is fitted, or followed (12A).
  const u = box.x / box.width,
    v = box.y / box.height,
    point = game.scene?.toWorld(u, v) ?? {
      x: u * game.latest.size.width,
      y: v * game.latest.size.height,
    };
  input.aimX = Math.round(
    Math.max(0, Math.min(game.latest.size.width, point.x)),
  );
  input.aimY = Math.round(
    Math.max(0, Math.min(game.latest.size.height, point.y)),
  );
}
function createPointerRelease({
  state,
  keyboard,
  clear,
  aim,
  mouseButtons,
  send,
}: {
  state: { mousePointer: number | undefined };
  keyboard: KeyboardInput;
  clear(): void;
  aim(e: PointerEvent): void;
  mouseButtons(mask: number): void;
  send(): void;
}) {
  function releaseMouse(e: PointerEvent) {
    if (e.pointerId !== state.mousePointer) return;
    if (e.type !== "pointerup") {
      clear();
      return;
    }
    state.mousePointer = undefined;
    if (e.type === "pointerup" && mouseAims(keyboard)) aim(e);
    mouseButtons(0);
    send();
  }

  return releaseMouse;
}
export function bindMouse(
  { host, game, keyboard, touchDeck, modalInput, clear, send }: DesktopBinding,
  buttons: ButtonMerge,
  state: { input: Input; mousePointer: number | undefined },
) {
  const aim = (event: PointerEvent) =>
    aimPointer(event, host, game, state.input);
  host.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse" && mouseAims(keyboard)) aim(e);
  });
  /**
   * Left holds the hook, right charges a bomb (`ButtonMerge`). Aim travels
   * with each change while the mouse owns it: the hook reads it on the press,
   * the bomb on the release.
   */
  function mouseButtons(mask: number): void {
    const held = buttons.pointer(mask);
    if (held) Object.assign(state.input, held);
  }
  host.addEventListener("contextmenu", (e) => e.preventDefault());
  host.addEventListener("pointerdown", (e) => {
    if (game.menuOpen() || modalInput.blocked()) return;
    if ((e.button !== 0 && e.button !== 2) || e.pointerType !== "mouse") return;
    if (touchDeck.dataset.active === "true") clear();
    e.preventDefault();
    host.focus();
    keyboard.aimSource = "mouse";
    state.mousePointer = e.pointerId;
    host.setPointerCapture(e.pointerId);
    aim(e);
    mouseButtons(ButtonMerge.pressed(e.button, e.buttons));
    send();
  });
  // A chord: the second button pressed or released while the first is held.
  host.addEventListener("pointermove", (e) => {
    if (
      e.pointerId !== state.mousePointer ||
      (e.buttons & 3) === buttons.buttons
    )
      return;
    if (mouseAims(keyboard)) aim(e);
    mouseButtons(e.buttons);
    send();
  });
  const releaseMouse = createPointerRelease({
    state,
    keyboard,
    clear,
    aim,
    mouseButtons,
    send,
  });
  host.addEventListener("pointerup", releaseMouse);
  host.addEventListener("pointercancel", releaseMouse);
  host.addEventListener("lostpointercapture", releaseMouse);
}
