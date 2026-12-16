import {
  STANDARD_PAD,
  type PadBinding,
  type PadMapping,
  type PadSnapshot,
} from "../client/controller-gamepad.js";
import { MAX_PLAYERS } from "../engine/tuning.js";
import {
  LOCAL_KEYBOARD_PRESETS,
  keyboardKeyLabel,
  type KeyboardControls,
} from "../client/controller-keyboard.js";
import { MAX_RIDER_NAME } from "../engine/rider-name.js";
import { node as createNode } from "./dom.js";
interface KeyboardRow {
  name: HTMLInputElement;
  controls: Record<keyof KeyboardControls, HTMLSelectElement>;
}
export interface PadRow {
  pad: PadSnapshot;
  enabled: HTMLInputElement;
  name: HTMLInputElement;
  status: HTMLElement;
  detail: HTMLElement;
  error?: string;
  mapping?: PadMapping;
  calibration?: { step: number; neutral: boolean; bindings: PadBinding[] };
}
export function setupForm(
  app: HTMLElement,
  env: { document: Document; backUrl: string },
) {
  const node: typeof createNode = (tag, text, className) =>
    createNode(tag, text, className, env.document);
  const panel = node("main", "", "local-setup");
  panel.append(
    node("h1", "PLAY LOCAL"),
    node(
      "p",
      "Connect your controllers, then press a button on each one to detect it. Up to eight players share this screen; AI fills the spare seats up to six riders.",
    ),
  );
  const help = node(
    "p",
    "Standard controls: D-pad or left stick to steer. Hold the bottom face button to aim, release to fire. Start rematches after closing the results. Controllers with a different layout can be configured below.",
  );
  const status = node("p");
  status.setAttribute("role", "status");
  const retry = node("button", "RETRY DETECTION");
  retry.hidden = true;
  const list = node("section", "", "local-setup-list");
  const keyboardList = node("section", "", "local-setup-list");
  const addKeyboard = node("button", "ADD KEYBOARD PLAYER");
  const start = node("button", "START LOCAL GAME");
  start.disabled = true;
  const back = node("a", "BACK");
  back.href = env.backUrl;
  const actions = node("div", "", "local-setup-actions");
  actions.append(start, back);
  panel.append(
    help,
    status,
    retry,
    list,
    node(
      "p",
      "Add one keyboard player per keyboard-mode controller. Left / right / fire defaults: A / D / Space, then E / F / M, then I / G / K. You can change every key below.",
    ),
    keyboardList,
    addKeyboard,
    actions,
  );
  app.replaceChildren(panel);
  const rows = new Map<number, PadRow>();
  const keyboards = new Map<number, KeyboardRow>();
  const selected = () =>
    [...rows.values()].filter((r) => r.enabled.checked && r.pad.connected);
  return {
    node,
    status,
    retry,
    start,
    list,
    keyboardList,
    addKeyboard,
    rows,
    keyboards,
    selected,
  };
}
export type SetupForm = ReturnType<typeof setupForm>;
export function addKeyboardPlayer({
  node,
  selected,
  keyboardList,
  keyboards,
}: SetupForm) {
  // Each keyboard player takes its own preset, and there are fewer presets than seats.
  if (
    selected().length + keyboards.size >= MAX_PLAYERS ||
    keyboards.size >= LOCAL_KEYBOARD_PRESETS.length
  )
    return;
  let slot = 0;
  while (keyboards.has(slot)) slot++;
  const preset = LOCAL_KEYBOARD_PRESETS[slot]!;
  const row = node("div", "", "local-pad local-keyboard"),
    name = node("input");
  name.type = "text";
  name.value = `Keyboard ${slot + 1}`;
  name.maxLength = MAX_RIDER_NAME;
  name.setAttribute("aria-label", `Keyboard ${slot + 1} player name`);
  row.append(name);
  const fields = node("div", "", "local-keys");
  const controls = {} as Record<keyof KeyboardControls, HTMLSelectElement>;
  for (const control of ["left", "right", "bomb"] as const) {
    const label = node(
        "label",
        control === "bomb" ? "FIRE" : control.toUpperCase(),
      ),
      select = node("select");
    select.setAttribute("aria-label", `Keyboard ${slot + 1} ${control}`);
    const choices = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]
      .map((letter) => `Key${letter}`)
      .concat(
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"],
        [..."0123456789"].map((n) => `Digit${n}`),
      );
    for (const code of choices) {
      const option = node("option", keyboardKeyLabel(code));
      option.value = code;
      option.selected = code === preset[control];
      select.append(option);
    }
    controls[control] = select;
    label.append(select);
    fields.append(label);
  }
  const remove = node("button", "REMOVE");
  remove.setAttribute("aria-label", `Remove keyboard ${slot + 1}`);
  remove.onclick = () => {
    keyboards.delete(slot);
    row.remove();
  };
  row.append(fields, remove);
  keyboardList.append(row);
  keyboards.set(slot, { name, controls });
}

export function addController(
  { node, selected, keyboards, list, rows }: SetupForm,
  pad: PadSnapshot,
) {
  const row = node("div", "", "local-pad"),
    label = node("label"),
    enabled = node("input"),
    name = node("input");
  enabled.type = "checkbox";
  enabled.checked = selected().length + keyboards.size < MAX_PLAYERS;
  enabled.setAttribute("aria-label", `Use controller ${pad.index + 1}`);
  name.type = "text";
  name.value = `Player ${pad.index + 1}`;
  name.maxLength = MAX_RIDER_NAME;
  name.setAttribute("aria-label", `Controller ${pad.index + 1} player name`);
  label.append(enabled, node("span", `PAD ${pad.index + 1}`), name);
  const detail = node("small", pad.id),
    connection = node("small");
  const configure = node("button", "CONFIGURE CONTROLS");
  const entry: PadRow = {
    pad,
    enabled,
    name,
    status: connection,
    detail,
    ...(pad.mapping === "standard" ? { mapping: STANDARD_PAD } : {}),
  };
  configure.onclick = () => {
    entry.error = undefined;
    entry.mapping = undefined;
    entry.calibration = { step: 0, neutral: false, bindings: [] };
  };
  row.append(label, detail, connection, configure);
  list.append(row);
  rows.set(pad.index, entry);
}
