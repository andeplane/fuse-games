import { el as element } from "fuse-ui";
import {
  defaultRoomSettings,
  type RoomSettings,
} from "../engine/room-settings.js";
import {
  POWERUP_PRESETS,
  RARITIES,
  rarityOf,
  weightFor,
} from "./powerup-rarity.js";
import type { PickupType } from "../engine/game.js";

function weightControls(draft: RoomSettings) {
  // Presets rewrite every weight; rarity chips scale each power-up's default so "common" always means the same thing across rooms.
  const defaults = defaultRoomSettings().weights;
  const inputs = new Map<string, HTMLInputElement>();
  const chips = new Map<string, HTMLButtonElement[]>();
  const percentages = new Map<string, HTMLElement>();
  const recalc = () => {
    const total = Object.values(draft.weights).reduce(
      (sum, weight) => sum + (weight ?? 0),
      0,
    );
    for (const [type, output] of percentages)
      output.textContent = `${total ? (((draft.weights[type as PickupType] ?? 0) / total) * 100).toFixed(1) : "0"}%`;
    for (const [type, buttons] of chips) {
      const current = rarityOf(
        type as PickupType,
        draft.weights[type as PickupType] ?? 0,
        defaults,
      );
      for (const button of buttons)
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.rarity === current),
        );
    }
  };
  const setWeight = (type: PickupType, weight: number) => {
    draft.weights[type] = weight;
    const input = inputs.get(type);
    if (input) input.value = String(weight);
    recalc();
  };
  return { defaults, inputs, chips, percentages, recalc, setWeight };
}
type WeightControls = ReturnType<typeof weightControls>;

function powerupRow(
  type: PickupType,
  title: string,
  draft: RoomSettings,
  controls: WeightControls,
  commit: () => void,
) {
  const { chips, defaults, inputs, percentages, recalc, setWeight } = controls;
  const row = element("div");
  row.className = "powerup-row";
  const rarityRow = element("div");
  rarityRow.className = "powerup-rarity";
  rarityRow.setAttribute("role", "group");
  rarityRow.setAttribute("aria-label", `${title} rarity`);
  const buttons: HTMLButtonElement[] = [];
  for (const rarity of RARITIES) {
    const chip = element("button", rarity.toUpperCase());
    chip.type = "button";
    chip.dataset.rarity = rarity;
    chip.onclick = () => {
      setWeight(type, weightFor(type, rarity, defaults));
      commit();
    };
    buttons.push(chip);
    rarityRow.append(chip);
  }
  chips.set(type, buttons);
  const label = element("label", title),
    input = element("input"),
    percent = element("span");
  input.type = "number";
  input.min = "0";
  input.max = "10000";
  input.value = String(draft.weights[type] ?? 0);
  input.oninput = () => {
    draft.weights[type] = Math.max(
      0,
      Math.min(10000, Math.round(Number(input.value) || 0)),
    );
    recalc();
    commit();
  };
  label.append(input, percent);
  percentages.set(type, percent);
  inputs.set(type, input);
  row.append(label, rarityRow);
  return row;
}

export function appendPowerups(
  body: HTMLElement,
  draft: RoomSettings,
  labels: Record<PickupType, string>,
  commit: () => void,
) {
  const controls = weightControls(draft);
  const { setWeight, defaults } = controls;
  const presetRow = element("div");
  presetRow.className = "powerup-presets";
  // A preset writes every weight before one publish; a chip or a typed weight publishes on its own.
  for (const [name, weights] of Object.entries(POWERUP_PRESETS)) {
    const button = element("button", name);
    button.type = "button";
    button.onclick = () => {
      for (const type of Object.keys(labels) as PickupType[])
        setWeight(type, weights(type, defaults));
      commit();
    };
    presetRow.append(button);
  }
  body.append(presetRow);
  for (const [type, title] of Object.entries(labels)) {
    body.append(powerupRow(type as PickupType, title, draft, controls, commit));
  }
  return controls.recalc;
}
