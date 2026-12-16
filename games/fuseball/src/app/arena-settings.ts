import { button, el } from "fuse-ui";
import {
  TEAM_MAP_IDS,
  isTeamMapId,
  RANDOM,
  mapOf,
  type MapId,
} from "../engine/index.js";
import { MAP_BLURBS, MAP_ORDER, MODES } from "./presenter.js";
import { seedFromText } from "./session.js";
import { mapThumb } from "./arena-thumbnail.js";
import { setText, rollSeed } from "./page-services.js";

/** The arenas as a grid of buttons; `onPick` hears a choice, `update` shows the room's. */
export function createMapPicker(onPick: (id: MapId) => void) {
  const element = el("div", "", "fb-maps");
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Arena");
  const buttons = new Map<MapId, HTMLButtonElement>();
  for (const id of [...MAP_ORDER, ...TEAM_MAP_IDS]) {
    const map = mapOf(id);
    const choice = button("", "fb-map");
    choice.dataset.map = id;
    choice.append(
      mapThumb(map),
      el("strong", map.name.toUpperCase()),
      el("small", MAP_BLURBS[id]),
    );
    choice.onclick = () => onPick(id);
    buttons.set(id, choice);
    element.append(choice);
  }
  let previewSeed = 0;
  return {
    element,
    update(selected: MapId, editable: boolean, seed = 0) {
      if (selected === RANDOM && previewSeed !== seed) {
        buttons
          .get(RANDOM)!
          .querySelector("svg")!
          .replaceWith(mapThumb(mapOf(RANDOM, seed)));
        previewSeed = seed;
      }
      // Only the arenas of the mode being played are offered: team arenas for teams, the rest for a duel.
      const teams = isTeamMapId(selected);
      for (const [id, choice] of buttons) {
        choice.hidden = isTeamMapId(id) !== teams;
        choice.setAttribute("aria-pressed", String(id === selected));
        choice.disabled = !editable && id !== selected;
        choice.classList.toggle("fb-map-locked", !editable);
      }
    },
  };
}

/** Duel, 2 v 2 or 3 v 3 as a row of buttons; `onPick` hears a choice, `update` shows the room's. */
export function createModePicker(onPick: (size: number) => void) {
  const element = el("div", "", "fb-modes");
  element.setAttribute("role", "group");
  element.setAttribute("aria-label", "Mode");
  const buttons = MODES.map((mode) => {
    const choice = button("", "fb-mode");
    choice.dataset.size = String(mode.size);
    choice.append(el("strong", mode.name), el("small", mode.blurb));
    choice.onclick = () => onPick(mode.size);
    element.append(choice);
    return { size: mode.size, choice };
  });
  return {
    element,
    update(size: number, editable: boolean) {
      for (const { size: each, choice } of buttons) {
        choice.setAttribute("aria-pressed", String(each === size));
        choice.disabled = !editable && each !== size;
      }
    },
  };
}

/** Commit on submit, so room updates cannot interrupt typing a seed. */
export function createSeedPicker(onSeed: (seed: number) => void) {
  const element = el("form", "", "fb-seed"),
    label = el("label", "Seed"),
    input = el("input"),
    apply = button("APPLY"),
    reroll = button("RE-ROLL"),
    error = el("p", "", "fb-seed-error");
  input.type = "text";
  input.inputMode = "numeric";
  input.maxLength = 10;
  input.setAttribute("aria-label", "Level seed");
  input.setAttribute("aria-describedby", "fb-seed-error");
  error.id = "fb-seed-error";
  error.setAttribute("role", "status");
  error.hidden = true;
  label.append(input);
  apply.type = "submit";
  reroll.type = "button";
  element.append(label, apply, reroll, error);
  element.onsubmit = (event) => {
    event.preventDefault();
    const seed = seedFromText(input.value);
    error.hidden = seed !== undefined;
    input.setAttribute("aria-invalid", String(seed === undefined));
    if (seed === undefined) {
      setText(error, "Enter a whole number from 0 to 4294967295.");
      return;
    }
    onSeed(seed);
  };
  reroll.onclick = () => {
    const rolled = rollSeed(),
      seed = rolled === displayed ? (rolled + 1) >>> 0 : rolled;
    input.value = String(seed);
    error.hidden = true;
    input.setAttribute("aria-invalid", "false");
    onSeed(seed);
  };
  let displayed: number | undefined;
  return {
    element,
    update(map: MapId, seed: number, editable: boolean) {
      element.hidden = map !== RANDOM;
      if (displayed !== seed) {
        input.value = String(seed);
        displayed = seed;
        error.hidden = true;
        input.setAttribute("aria-invalid", "false");
      }
      input.disabled = apply.disabled = reroll.disabled = !editable;
      apply.hidden = reroll.hidden = !editable;
    },
  };
}
