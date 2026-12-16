import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import { clampCamera, placeAt, toMap, type Camera } from "./layout.js";
import type { TownScreen } from "./screen.js";
/** A pointer that moved less than this (px) between down and up is a tap, not a drag. */
const TAP_SLOP = 8;
/** The place under a pointer, or -1. */
function pointer(town: TownScreen, event: MouseEvent) {
  if (!town.viewport.view || !town.viewport.camera) return -1;
  const box = town.surface.canvas.getBoundingClientRect();
  return placeAt(
    toMap(
      town.viewport.view,
      town.viewport.camera,
      event.clientX - box.left,
      event.clientY - box.top,
    ),
    town.viewport.labels,
  );
}
function pan(town: TownScreen, delta: Camera, from: Camera) {
  if (!town.viewport.view) return;
  town.viewport.follow = false;
  town.viewport.camera = clampCamera(town.viewport.view, {
    x: from.x + delta.x,
    y: from.y + delta.y,
  });
}
function press(town: TownScreen, event: PointerEvent): void {
  if (playtestInputBlocked(town.surface.game.ownerDocument)) return;
  if (
    town.viewport.press ||
    !town.viewport.camera ||
    (event.pointerType === "mouse" && event.button)
  )
    return;
  town.viewport.press = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    camera: town.viewport.camera,
    dragged: false,
  };
  town.surface.canvas.setPointerCapture?.(event.pointerId);
}
function drag(town: TownScreen, event: PointerEvent): void {
  if (town.viewport.press && town.viewport.press.id === event.pointerId) {
    const dx = event.clientX - town.viewport.press.x,
      dy = event.clientY - town.viewport.press.y;
    if (
      !town.viewport.press.dragged &&
      dx * dx + dy * dy > TAP_SLOP * TAP_SLOP
    ) {
      town.viewport.press.dragged = true;
      town.surface.canvas.classList.add("dragging");
      town.viewport.hover = -1;
    }
    if (town.viewport.press.dragged)
      pan(town, { x: dx, y: dy }, town.viewport.press.camera);
    return;
  }
  if (event.pointerType !== "mouse") return;
  town.viewport.hover = town.actions.model?.walk ? pointer(town, event) : -1;
  town.surface.canvas.style.cursor = town.viewport.hover >= 0 ? "pointer" : "";
}
export function createBoardInput(town: TownScreen) {
  town.surface.canvas.addEventListener("pointerdown", (event) => {
    press(town, event);
  });
  town.surface.canvas.addEventListener("pointermove", (event) => {
    drag(town, event);
  });
  const release = (event: PointerEvent, cancelled: boolean) => {
    if (!town.viewport.press || town.viewport.press.id !== event.pointerId)
      return;
    const tapped = !town.viewport.press.dragged && !cancelled;
    town.viewport.press = undefined;
    town.surface.canvas.classList.remove("dragging");
    if (!tapped) return;
    const at = pointer(town, event);
    if (at >= 0) town.actions.walk(at);
  };
  const stopPlaytestInput = registerPlaytestInput(
    town.surface.game.ownerDocument,
    {
      cancel: () => {
        if (
          town.viewport.press &&
          town.surface.canvas.hasPointerCapture?.(town.viewport.press.id)
        )
          town.surface.canvas.releasePointerCapture?.(town.viewport.press.id);
        town.viewport.press = undefined;
        town.viewport.hover = -1;
        town.surface.canvas.classList.remove("dragging");
      },
    },
  );
  town.surface.canvas.addEventListener("pointerup", (event) =>
    release(event, false),
  );
  town.surface.canvas.addEventListener("pointercancel", (event) =>
    release(event, true),
  );
  town.surface.canvas.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse" && !town.viewport.press)
      town.viewport.hover = -1;
  });
  town.surface.canvas.addEventListener(
    "wheel",
    (event) => {
      if (!town.viewport.camera || event.ctrlKey) return;
      event.preventDefault();
      pan(town, { x: -event.deltaX, y: -event.deltaY }, town.viewport.camera);
    },
    { passive: false },
  );
  return { stopPlaytestInput };
}
