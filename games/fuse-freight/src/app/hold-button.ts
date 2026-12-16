import { playtestInputBlocked } from "fuse-ui/playtest-input";
import { button } from "fuse-ui";
import { HeldControls } from "./controls.js";

/** A button that holds `bits` while a pointer is down on it. */
export function holdButton(
  label: string,
  className: string,
  bits: number,
  controls: HeldControls,
): HTMLButtonElement {
  const pad = button(label, className);
  const source = `pad:${className}:${label}`;
  let captured = false;
  const down = (event: PointerEvent) => {
    if (playtestInputBlocked(document)) return;
    event.preventDefault();
    try {
      // Keeps the press while the thumb slides off the pad; a pointer the browser no longer tracks cannot be captured.
      pad.setPointerCapture(event.pointerId);
      captured = true;
    } catch {
      // Uncaptured, the press ends when the thumb leaves the pad, since its pointerup may land elsewhere.
      captured = false;
    }
    pad.classList.add("held");
    controls.hold(source, bits);
  };
  const up = () => {
    pad.classList.remove("held");
    controls.hold(source, 0);
  };
  pad.addEventListener("pointerdown", down);
  pad.addEventListener("pointerup", up);
  pad.addEventListener("pointercancel", up);
  pad.addEventListener("lostpointercapture", up);
  pad.addEventListener("pointerleave", () => {
    if (!captured) up();
  });
  pad.addEventListener("contextmenu", (event) => event.preventDefault());
  return pad;
}
