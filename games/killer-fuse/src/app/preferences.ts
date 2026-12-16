import { el } from "fuse-ui";
import { HOLD_TO_FLAP_KEY, holdToFlapFrom } from "./controls.js";
import { HOLD_TO_FLAP } from "./guide.js";
import { store, query, MUTED, MUSIC_ON, EFFECTS_ON } from "./page-services.js";

/** This device's "Hold to flap" choice, kept in local storage; the room's controls follow a change at once. */
export let holdToFlap = holdToFlapFrom(store.getItem(HOLD_TO_FLAP_KEY));
let onHoldToFlap: (on: boolean) => void = () => undefined;
function holdToFlapToggle(): HTMLElement {
  const label = el("label", "", "kf-shared kf-hold"),
    box = el("input");
  box.type = "checkbox";
  box.checked = holdToFlap;
  box.onchange = () => {
    holdToFlap = box.checked;
    store.setItem(HOLD_TO_FLAP_KEY, holdToFlap ? "1" : "0");
    onHoldToFlap(holdToFlap);
  };
  label.title = HOLD_TO_FLAP.how;
  label.append(box, el("span", HOLD_TO_FLAP.label));
  return label;
}

/** A labelled checkbox in the game's own style; the handler is given the new state. */
export function checkbox(
  text: string,
  checked: boolean,
  onChange: (on: boolean) => void,
): HTMLElement {
  const label = el("label", "", "kf-shared"),
    box = el("input");
  box.type = "checkbox";
  box.checked = checked;
  box.onchange = () => onChange(box.checked);
  label.append(box, el("span", text));
  return label;
}

/** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
export const drawAhead = query.get("lead") !== "off";
/** For latency measurements: `?probe` publishes where this device's unit was last drawn as `window.__killerFuseProbe`. */
export const probe = query.has("probe");
/** `?mute` (previews, smoke runs) silences the page whatever was stored, and writes no choice of its own. */
export const forcedMute = query.has("mute");
interface SoundChoices {
  muted: boolean;
  effectsOn: boolean;
}
/** This device's stored sound choices, with `?mute` overriding the master one. */
export const soundChoices = (): SoundChoices => ({
  muted:
    forcedMute ||
    (store.getItem(MUTED) === null
      ? store.getItem(MUSIC_ON) === "0" && store.getItem(EFFECTS_ON) === "0"
      : store.getItem(MUTED) === "1"),
  effectsOn: store.getItem(EFFECTS_ON) !== "0",
});
/** Device controls apply immediately, including when opened over a running match. */
export function preferences(
  onEffectsChange?: (on: boolean) => void,
): HTMLElement {
  const panel = el("div", "", "kf-preferences");
  const effects = checkbox("Sound effects", soundChoices().effectsOn, (on) => {
    store.setItem(EFFECTS_ON, on ? "1" : "0");
    onEffectsChange?.(on);
  });
  effects.querySelector("input")!.disabled = forcedMute;
  panel.append(effects, holdToFlapToggle());
  return panel;
}
export function listenToFlapPreference(handler: typeof onHoldToFlap) {
  onHoldToFlap = handler;
}
