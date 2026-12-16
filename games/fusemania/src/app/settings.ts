import type { GameAudio } from "fuse-ui/game-audio";
import { keyLabel, RESERVED_CODES, type Prefs } from "./prefs.js";
import { createControls } from "./settings-controls.js";
import { createKeyEditor } from "./settings-keys.js";
import { createScroll, createOffsets } from "./settings-fields.js";
import { createCalibration } from "./settings-calibration.js";
export {
  speedText,
  signedMs,
  offsetText,
  audioText,
  visualText,
  SPEED_STEP,
  OFFSET_STEP_MS,
} from "./settings-fields.js";
export {
  BEAT_MS,
  COUNT_IN,
  CALIBRATION_CLICKS,
  CALIBRATION_LOOP_MS,
  SOUND_OFF,
  SOUND_LOCKED,
  EFFECTS_OFF,
  INTERRUPTED,
  calibrationText,
} from "./settings-calibration.js";

/**
 * The settings panel: the keys, the scroll, the three timing offsets and the tap calibration that measures the audio
 * and input ones. It owns no preferences: it reads them from the page and hands every change back as a new object.
 */
export interface SettingsOptions {
  document: Document;
  /** The current preferences; read on every render. */
  prefs(): Prefs;
  /** The new preferences after any change; the page saves and applies them. */
  onChange(prefs: Prefs): void;
  audio: GameAudio;
  /** `performance.now()`. */
  now(): number;
  /** Runs `run` every `ms` until the returned function is called (the browser adapter is setInterval/clearInterval). */
  every(run: () => void, ms: number): () => void;
}
export interface SettingsPanel {
  element: HTMLElement;
  /** Re-reads `prefs()` (they changed elsewhere). */
  refresh(): void;
  /** True while a key is being captured for a binding or a calibration is running: the page must not treat key presses as anything else. */
  readonly busy: boolean;
  /** Cancels a key capture and stops a calibration (the dialog closed, the page hid). */
  cancel(): void;
  dispose(): void;
}

const MODIFIER = /^(?:Control|Alt|Meta|Shift)(?:Left|Right)$/;

type KeyEditor = ReturnType<typeof createKeyEditor>;
type Calibration = ReturnType<typeof createCalibration>;

function ignoredKey(event: KeyboardEvent, keys: KeyEditor, render: () => void) {
  const key = event.code;
  // The browser's own keys stay the browser's: Tab, reload, the developer tools, a shortcut with a modifier.
  const shortcut =
    (event.ctrlKey || event.metaKey || event.altKey) && !MODIFIER.test(key);
  if (RESERVED_CODES.includes(key)) {
    if (keys.action) {
      keys.stop(`${keyLabel(key)} cannot be bound.`);
      render();
    }
    return true;
  }
  return shortcut;
}

/** While the panel is busy every key is its own: a binding, a tap, or Escape to stop. */
function panelKey(
  event: KeyboardEvent,
  keys: KeyEditor,
  calibration: Calibration,
  render: () => void,
) {
  const run = calibration.running();
  if (!keys.action && !run) return;
  event.stopPropagation();
  const key = event.code;
  if (key === "Escape") {
    event.preventDefault();
    keys.stop();
    calibration.stop("");
    render();
    return;
  }
  if (ignoredKey(event, keys, render)) return;
  event.preventDefault();
  if (event.repeat) return;
  if (keys.action) keys.capture(keys.action, key);
  else if (run) calibration.tap(run, event.timeStamp);
}

export function createSettingsPanel(options: SettingsOptions): SettingsPanel {
  const doc = options.document;
  let listening = false;
  let disposed = false;
  const controls = createControls(options, {
    render,
    change,
    disposed: () => disposed,
  });
  const element = controls.el("div", "", "fm-settings");
  const keys = createKeyEditor(controls, (note) => calibration.stop(note));
  const scroll = createScroll(controls);
  const offsets = createOffsets(controls);
  const calibration = createCalibration(controls, keys.stop);
  offsets.append(calibration.element);
  function busy() {
    return keys.action !== undefined || calibration.running() !== undefined;
  }

  const onKey = (event: KeyboardEvent) =>
    panelKey(event, keys, calibration, render);

  function change(next: Prefs): void {
    options.onChange(next);
    render();
  }
  function render(): void {
    if (disposed) return;
    // A control that is about to be hidden takes the keyboard focus with it: note it, and hand the focus on.
    const focused = doc.activeElement;
    const prefs = options.prefs();
    keys.render(prefs);
    scroll.render(prefs);
    offsets.render(prefs);
    calibration.render();
    const active = busy();
    if (active !== listening) {
      listening = active;
      if (active) doc.addEventListener("keydown", onKey, true);
      else doc.removeEventListener("keydown", onKey, true);
    }
    calibration.restoreFocus(focused);
  }

  element.append(keys.element, scroll.element, offsets.element);
  render();

  return {
    element,
    refresh: render,
    get busy() {
      return busy();
    },
    cancel() {
      if (disposed) return;
      keys.stop();
      calibration.stop("");
      render();
    },
    dispose() {
      if (disposed) return;
      keys.stop();
      calibration.stop("");
      render();
      disposed = true;
      element.remove();
    },
  };
}
