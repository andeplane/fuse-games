import { button, el } from "fuse-ui";
import type { HeldControls } from "./controls.js";
import {
  LEFT,
  RIGHT,
  UP,
  DOWN,
  JUMP,
  FIRE,
  ROPE,
  NEXT,
  PREV,
  CARVE,
  SLOT1,
  SLOT2,
  SLOT3,
  SLOT4,
  SLOT5,
} from "../engine/index.js";
interface PadInput {
  controls: HeldControls;
  canControl: () => boolean;
  pointer: (source: string, bits: number) => void;
}
function bindButton(
  key: HTMLButtonElement,
  bits: number,
  binding: string,
  { controls, canControl, pointer }: PadInput,
) {
  key.onpointerdown = (event) => {
    if (!canControl()) return;
    event.preventDefault();
    key.setPointerCapture(event.pointerId);
    pointer(`touch:${event.pointerId}`, bits);
  };
  const release = (event: PointerEvent) =>
    pointer(`touch:${event.pointerId}`, 0);
  key.onpointerup = release;
  key.onpointercancel = release;
  key.onlostpointercapture = release;
  key.onkeydown = (event) => {
    if ((event.code === "Space" || event.code === "Enter") && canControl()) {
      event.preventDefault();
      controls.set(binding, bits);
    }
  };
  key.onkeyup = (event) => {
    if (event.code === "Space" || event.code === "Enter") {
      event.preventDefault();
      controls.set(binding, 0);
    }
  };
  key.onblur = () => controls.set(binding, 0);
}
export function createPads(
  pad: HTMLElement,
  controls: HeldControls,
  canControl: () => boolean,
) {
  const padInput: PadInput = {
    controls,
    canControl,
    pointer: (source, value) => controls.setTouch(source, value),
  };
  const slotInput: PadInput = {
    controls,
    canControl,
    pointer: (source, value) => controls.set(source, value),
  };
  for (const [label, bits] of [
    ["LEFT", LEFT],
    ["RIGHT", RIGHT],
    ["AIM ↑", UP],
    ["AIM ↓", DOWN],
    ["JUMP", JUMP],
    ["ROPE", ROPE],
    ["CARVE", CARVE],
    ["PREV", PREV],
    ["NEXT", NEXT],
    ["FIRE", FIRE],
  ] as const) {
    const key = button(label, bits === FIRE ? "liero-fire" : "");
    key.dataset.bits = String(bits);
    bindButton(key, bits, `pad:${bits}`, padInput);
    pad.append(key);
  }
  const weaponBar = el("div", "", "liero-weapon-bar");
  const weaponButtons = [SLOT1, SLOT2, SLOT3, SLOT4, SLOT5].map(
    (bits, index) => {
      const key = button(`${index + 1}`),
        name = el("span"),
        charge = el("progress");
      charge.max = 1;
      charge.value = 1;
      charge.setAttribute("aria-label", `Weapon slot ${index + 1} charge`);
      key.append(name, charge);
      key.dataset.slot = String(index);
      key.setAttribute("aria-label", `Select weapon slot ${index + 1}`);
      bindButton(key, bits, `weapon:${index}`, slotInput);
      weaponBar.append(key);
      return { key, name, charge };
    },
  );

  return { weaponButtons, weaponBar };
}
