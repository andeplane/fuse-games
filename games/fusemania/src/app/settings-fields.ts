import type { Controls } from "./settings-controls.js";
import {
  MAX_AUDIO_MS,
  MAX_OFFSET_MS,
  MAX_SPEED,
  MAX_VISUAL_MS,
  MIN_SPEED,
  type Prefs,
  copyPrefs,
} from "./prefs.js";

export const SPEED_STEP = 0.25;
export const OFFSET_STEP_MS = 5;
const clamp = (value: number, [min, max]: readonly [number, number]) =>
  Math.max(min, Math.min(max, value));
/** `+35 ms`, `−10 ms`, `0 ms`. */
export const signedMs = (ms: number): string =>
  ms === 0 ? "0 ms" : `${ms > 0 ? "+" : "−"}${Math.abs(ms)} ms`;
export const speedText = (speed: number): string =>
  `${Math.round(speed * 100) / 100}x`;
export const offsetText = (ms: number): string =>
  ms === 0 ? "0 ms" : `${signedMs(ms)}: you tap ${ms > 0 ? "late" : "early"}`;
export const audioText = (ms: number): string =>
  ms === 0
    ? "0 ms"
    : `${signedMs(ms)} · sound ${ms > 0 ? "arrives late" : "arrives early"}`;
export const visualText = (ms: number): string =>
  ms === 0
    ? "0 ms"
    : `${signedMs(ms)}: arrows drawn ${ms > 0 ? "earlier" : "later"}`;

export function createScroll(controls: Controls) {
  const { el, button, section, uid, disposed, options, change, render } =
    controls;
  const scroll = section("Scroll");
  const speedField = el("div", "", "fm-settings-field"),
    speedHead = el("div", "", "fm-settings-field-head"),
    speedLabel = el("label", "SPEED", "fm-settings-label"),
    speedValue = el("span", "", "fm-settings-value"),
    speed = el("input", "", "fm-settings-range");
  speed.type = "range";
  speed.id = `${uid}-speed`;
  speed.setAttribute("min", String(MIN_SPEED));
  speed.setAttribute("max", String(MAX_SPEED));
  speed.setAttribute("step", String(SPEED_STEP));
  speedLabel.setAttribute("for", speed.id);
  speed.addEventListener("input", () => {
    if (disposed()) return;
    const raw = Number(speed.value);
    if (!Number.isFinite(raw)) return render();
    const value = clamp(Math.round(raw / SPEED_STEP) * SPEED_STEP, [
      MIN_SPEED,
      MAX_SPEED,
    ]);
    const prefs = options.prefs();
    if (value === prefs.speed) render();
    else change({ ...copyPrefs(prefs), speed: value });
  });
  speedHead.append(speedLabel, speedValue);
  speedField.append(speedHead, speed);

  const directionField = el("div", "", "fm-settings-field"),
    directionLabel = el("span", "DIRECTION", "fm-settings-label"),
    direction = el("div", "", "fm-settings-toggle"),
    onTop = button("TARGETS ON TOP", "fm-settings-choice"),
    atBottom = button("TARGETS AT BOTTOM", "fm-settings-choice");
  directionLabel.id = `${uid}-direction`;
  direction.setAttribute("role", "group");
  direction.setAttribute("aria-labelledby", directionLabel.id);
  const setDown = (down: boolean) => {
    if (disposed()) return;
    const prefs = options.prefs();
    if (prefs.down === down) render();
    else change({ ...copyPrefs(prefs), down });
  };
  onTop.addEventListener("click", () => setDown(false));
  atBottom.addEventListener("click", () => setDown(true));
  direction.append(onTop, atBottom);
  directionField.append(directionLabel, direction);
  scroll.append(speedField, directionField);

  function renderScroll(prefs: Prefs): void {
    const text = speedText(prefs.speed);
    speed.value = String(prefs.speed);
    speed.setAttribute("aria-valuetext", text);
    speedValue.textContent = text;
    onTop.setAttribute("aria-pressed", String(!prefs.down));
    atBottom.setAttribute("aria-pressed", String(prefs.down));
  }

  return { element: scroll, render: renderScroll };
}

/** A slider between a − and a + button, for one of the offsets. */
function offsetField(
  controls: Controls,
  spec: {
    key: "offsetMs" | "visualMs" | "audioMs";
    title: string;
    max: number;
    text(ms: number): string;
    hint: string;
  },
) {
  const { el, button, uid, disposed, options, change, render } = controls;
  const field = el("div", "", "fm-settings-field"),
    head = el("div", "", "fm-settings-field-head"),
    label = el("label", spec.title, "fm-settings-label"),
    value = el("span", "", "fm-settings-value"),
    stepper = el("div", "", "fm-settings-stepper"),
    less = button("−", "fm-settings-step"),
    more = button("+", "fm-settings-step"),
    range = el("input", "", "fm-settings-range");
  field.dataset.offset = spec.key;
  range.type = "range";
  range.id = `${uid}-${spec.key}`;
  range.setAttribute("min", String(-spec.max));
  range.setAttribute("max", String(spec.max));
  range.setAttribute("step", String(OFFSET_STEP_MS));
  label.setAttribute("for", range.id);
  const name = spec.title.toLowerCase();
  less.setAttribute("aria-label", `Lower ${name} by ${OFFSET_STEP_MS} ms`);
  more.setAttribute("aria-label", `Raise ${name} by ${OFFSET_STEP_MS} ms`);
  const set = (raw: number) => {
    if (disposed()) return;
    const prefs = options.prefs();
    if (!Number.isFinite(raw)) return render();
    const ms = clamp(Math.round(raw), [-spec.max, spec.max]);
    if (ms === prefs[spec.key]) render();
    else change({ ...copyPrefs(prefs), [spec.key]: ms });
  };
  range.addEventListener("input", () => set(Number(range.value)));
  // A calibrated offset is rarely on the grid: the buttons step to the next multiple, not past it.
  less.addEventListener("click", () =>
    set(
      (Math.ceil(options.prefs()[spec.key] / OFFSET_STEP_MS) - 1) *
        OFFSET_STEP_MS,
    ),
  );
  more.addEventListener("click", () =>
    set(
      (Math.floor(options.prefs()[spec.key] / OFFSET_STEP_MS) + 1) *
        OFFSET_STEP_MS,
    ),
  );
  head.append(label, value);
  stepper.append(less, range, more);
  field.append(head, stepper);
  if (spec.hint) field.append(el("p", spec.hint, "fm-settings-hint"));
  return {
    field,
    render(prefs: Prefs) {
      const ms = prefs[spec.key],
        text = spec.text(ms);
      range.value = String(ms);
      range.setAttribute("aria-valuetext", text);
      value.textContent = text;
      less.disabled = ms <= -spec.max;
      more.disabled = ms >= spec.max;
    },
  };
}
export function createOffsets(controls: Controls) {
  const { section } = controls;
  const timing = section("Timing");
  const inputOffset = offsetField(controls, {
    key: "offsetMs",
    title: "INPUT OFFSET",
    max: MAX_OFFSET_MS,
    text: offsetText,
    hint: "",
  });
  const visualOffset = offsetField(controls, {
    key: "visualMs",
    title: "VISUAL OFFSET",
    max: MAX_VISUAL_MS,
    text: visualText,
    hint: "Raise it if arrows reach the targets after the beat",
  });
  const audioOffset = offsetField(controls, {
    key: "audioMs",
    title: "AUDIO OFFSET",
    max: MAX_AUDIO_MS,
    text: audioText,
    hint: "For sound that arrives late: Bluetooth, a TV, a soundbar. Moves arrows and judging together",
  });

  return {
    element: timing,
    append(box: HTMLElement) {
      timing.append(
        inputOffset.field,
        audioOffset.field,
        visualOffset.field,
        box,
      );
    },
    render(prefs: Prefs) {
      inputOffset.render(prefs);
      audioOffset.render(prefs);
      visualOffset.render(prefs);
    },
  };
}
