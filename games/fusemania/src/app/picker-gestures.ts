import type { Carousel } from "./picker-rows.js";
/** A horizontal drag this long turns the carousel one song. */
const DRAG_STEP_PX = 56;
/** A sideways scroll that pauses this long is a new gesture. */
const WHEEL_IDLE_MS = 250;
export function bindGestures(
  { list, gesture }: Carousel,
  stepSong: (by: number) => boolean,
) {
  // A swipe or a sideways scroll turns the carousel, one song for each stretch of the drag.
  let dragFrom: { id: number; x: number } | undefined;
  list.addEventListener("pointerdown", (event) => {
    gesture.dragged = false;
    dragFrom = { id: event.pointerId, x: event.clientX };
  });
  list.addEventListener("pointermove", (event) => {
    if (!dragFrom || dragFrom.id !== event.pointerId) return;
    const moved = event.clientX - dragFrom.x;
    if (Math.abs(moved) < DRAG_STEP_PX) return;
    gesture.dragged = true;
    dragFrom.x = event.clientX;
    stepSong(moved < 0 ? 1 : -1);
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"])
    list.addEventListener(type, () => {
      dragFrom = undefined;
    });
  bindScroll(list, stepSong);
}
function bindScroll(list: Carousel["list"], stepSong: (by: number) => boolean) {
  let scrolled = 0,
    scrolledAt = 0;
  list.addEventListener(
    "wheel",
    (event) => {
      // A vertical scroll is the page's.
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      event.preventDefault();
      // One gesture adds up: a pause or a turn the other way starts again from nothing.
      if (
        event.timeStamp - scrolledAt > WHEEL_IDLE_MS ||
        scrolled * event.deltaX < 0
      )
        scrolled = 0;
      scrolledAt = event.timeStamp;
      scrolled += event.deltaX;
      if (Math.abs(scrolled) < DRAG_STEP_PX) return;
      stepSong(scrolled > 0 ? 1 : -1);
      scrolled = 0;
    },
    { passive: false },
  );
}
