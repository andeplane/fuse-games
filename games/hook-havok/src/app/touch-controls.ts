import { localPoint } from "fuse-ui";
import {
  TouchInput,
  type AimMode,
  type Pad,
  type TouchState,
} from "./touch-input.js";

export interface TouchControls {
  clear(): void;
  enable(value: boolean): void;
  mode(value: AimMode): void;
  destroy(): void;
}
const KNOB_TRAVEL = 32;
interface PadBinding {
  root: HTMLElement;
  model: TouchInput;
  signal: AbortSignal;
  enabled(): boolean;
  activate(): void;
  emit(cancelled?: boolean): void;
}
function bindPad(
  { pad, element, knob }: { pad: Pad; element: HTMLElement; knob: HTMLElement },
  { root, model, signal, enabled, activate, emit }: PadBinding,
) {
  const update = (event: PointerEvent) => {
    // Along the pad's own axes: a phone's play screen draws the arena turned when the phone is upright.
    const box = localPoint(element, event.clientX, event.clientY);
    const x = (box.x - box.width / 2) / (box.width / 2);
    const y = (box.y - box.height / 2) / (box.height / 2);
    if (!model.update(pad, event.pointerId, x, y)) return;
    if (pad === "move")
      knob.style.transform = `translate(${Math.max(-1, Math.min(1, x)) * KNOB_TRAVEL}px, ${Math.max(-1, Math.min(1, y)) * KNOB_TRAVEL}px)`;
    emit();
  };
  element.addEventListener(
    "pointerdown",
    (event) => {
      if (!enabled() || event.button !== 0) return;
      event.preventDefault();
      if (model.owns(pad, event.pointerId)) return;
      // Only the first thumb takes control from keyboard/mouse. The second must not release it.
      if (root.dataset.active !== "true") {
        activate();
        root.dataset.active = "true";
      }
      if (!model.begin(pad, event.pointerId)) return;
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        model.end(pad, event.pointerId);
        root.dataset.active = String(model.active);
        emit();
        return;
      }
      update(event);
    },
    { signal },
  );
  element.addEventListener(
    "pointermove",
    (event) => {
      if (enabled() && model.owns(pad, event.pointerId)) {
        event.preventDefault();
        update(event);
      }
    },
    { signal },
  );
  const end = (event: PointerEvent) => {
    if (model.end(pad, event.pointerId)) {
      knob.style.transform = "";
      root.dataset.active = String(model.active);
      emit(event.type !== "pointerup");
    }
  };
  for (const name of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
  ] as const)
    element.addEventListener(name, end, { signal });
  element.addEventListener("contextmenu", (e) => e.preventDefault(), {
    signal,
  });
}
export function createTouchControls(
  root: HTMLElement,
  changed: (state: TouchState, cancelled?: boolean) => void,
  activate: () => void,
): TouchControls {
  const model = new TouchInput(),
    abort = new AbortController();
  let enabled = false;
  const pads = (["move", "aim", "bomb"] as const).map((pad) => {
    const element = root.querySelector<HTMLElement>(`[data-pad="${pad}"]`)!;
    const knob = element.querySelector<HTMLElement>(".thumb-knob")!;
    return { pad, element, knob };
  });
  const paint = () => {
    const state = model.state;
    root.dataset.move = String(state.move);
    root.dataset.jump = String(state.jump);
    root.dataset.fire = String(state.fire);
    root.dataset.bomb = String(state.bomb);
    pads[1]!.element.dataset.firing = String(state.fire);
    pads[2]!.element.dataset.charging = String(state.bomb);
    pads[1]!.knob.style.transform = state.fire
      ? `translate(${state.direction.x * KNOB_TRAVEL}px, ${state.direction.y * KNOB_TRAVEL}px)`
      : "";
  };
  const emit = (cancelled = false) => {
    paint();
    changed(model.state, cancelled);
  };
  const clear = () => {
    model.clear();
    for (const { knob } of pads) knob.style.transform = "";
    paint();
  };
  const binding = {
    root,
    model,
    signal: abort.signal,
    enabled: () => enabled,
    activate,
    emit,
  };
  for (const pad of pads) bindPad(pad, binding);
  return {
    clear() {
      clear();
      root.dataset.active = "false";
    },
    enable(value) {
      enabled = value;
      root.dataset.enabled = String(value);
      if (!value) {
        clear();
        root.dataset.active = "false";
      }
    },
    mode(value) {
      clear();
      root.dataset.active = "false";
      model.mode = value;
    },
    destroy() {
      clear();
      abort.abort();
    },
  };
}
