import { createPlayScreen, localPoint } from "fuse-ui";
import type { GameRoom } from "./room.js";

export function createArenaTouch(game: GameRoom) {
  // Touch: the pad follows the thumb from where it came down; the button is the whole right side.
  let stickPointer = -1,
    origin = { x: 0, y: 0 };
  const stickRadius = () => game.arena.stick.clientWidth / 2,
    // Along the pad's own axes: the arena is drawn turned on an upright phone.
    stickPoint = (event: PointerEvent) =>
      localPoint(game.arena.stick, event.clientX, event.clientY);
  game.arena.stick.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    stickPointer = event.pointerId;
    game.arena.stick.setPointerCapture(event.pointerId);
    origin = stickPoint(event);
    game.input.touch.move(0, 0, stickRadius());
  });
  game.arena.stick.addEventListener("pointermove", (event) => {
    if (event.pointerId !== stickPointer) return;
    const at = stickPoint(event),
      radius = stickRadius(),
      dx = at.x - origin.x,
      dy = at.y - origin.y,
      clamp = (value: number) => Math.max(-radius, Math.min(radius, value));
    game.arena.knob.style.transform = `translate(${clamp(dx)}px, ${clamp(dy)}px)`;
    game.input.touch.move(dx, dy, radius);
  });
  const restStick = (event: PointerEvent) => {
    if (event.pointerId !== stickPointer) return;
    stickPointer = -1;
    game.arena.knob.style.transform = "";
    game.input.touch.rest();
  };
  game.arena.stick.addEventListener("pointerup", restStick);
  game.arena.stick.addEventListener("pointercancel", restStick);
  game.arena.flap.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    game.input.touch.hold(true);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"] as const)
    game.arena.flap.addEventListener(type, () => game.input.touch.hold(false));
  game.arena.strike.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    game.input.touch.strike(true);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"] as const)
    game.arena.strike.addEventListener(type, () =>
      game.input.touch.strike(false),
    );
  game.arena.touchRow.addEventListener("contextmenu", (event) =>
    event.preventDefault(),
  );
  // A phone's live game is the whole screen; the 16:9 arena is drawn turned when the phone is upright. The pads have
  // just moved under the thumbs, so whatever they held lets go.
  const playScreen = createPlayScreen({
    stage: game.arena.element,
    wide: true,
    onChange: () => {
      stickPointer = -1;
      game.arena.knob.style.transform = "";
      game.input.touch.rest();
      game.input.touch.hold(false);
      game.input.touch.strike(false);
    },
  });
  return { playScreen };
}
