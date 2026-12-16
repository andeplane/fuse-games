import { localPoint } from "fuse-ui";
import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { type PadSurface } from "./controls.js";

/** A real element as a pad: `knob`, when given, follows the thumb. */
export function surface(node: HTMLElement, knob?: HTMLElement): PadSurface {
  node.addEventListener("contextmenu", (event) => event.preventDefault());
  return {
    on(kind, listener) {
      const types =
        kind === "down"
          ? ["pointerdown"]
          : kind === "move"
            ? ["pointermove"]
            : ["pointerup", "pointercancel", "lostpointercapture"];
      for (const type of types)
        node.addEventListener(type, (event) => {
          if (kind === "down" && playtestInputBlocked(document)) return;
          const pointer = event as PointerEvent,
            at = localPoint(node, pointer.clientX, pointer.clientY);
          // Along the pad's own axes: the stage is drawn turned on an upright phone.
          listener({
            pointerId: pointer.pointerId,
            clientX: at.x,
            clientY: at.y,
            preventDefault: () => pointer.preventDefault(),
          });
        });
    },
    capture: (pointerId) => node.setPointerCapture(pointerId),
    watch(ended) {
      const types = ["pointerup", "pointercancel"] as const,
        listener = (event: PointerEvent) => ended(event);
      for (const type of types) window.addEventListener(type, listener);
      return () => {
        for (const type of types) window.removeEventListener(type, listener);
      };
    },
    box() {
      const { width, height } = localPoint(node, 0, 0);
      return { left: 0, top: 0, width, height };
    },
    show({ held, x, y }) {
      node.classList.toggle("held", held);
      if (knob)
        knob.style.transform = `translate(${(x * 70).toFixed(1)}%, ${(y * 70).toFixed(1)}%)`;
    },
  };
}
