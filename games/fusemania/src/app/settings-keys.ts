import type { Controls } from "./settings-controls.js";
import {
  ACTIONS,
  COLUMN_ACTIONS,
  MAX_KEYS,
  actionOf,
  bindKey,
  defaultPrefs,
  keyLabel,
  unbindKey,
  type Action,
  type Prefs,
} from "./prefs.js";
const NAMES: Record<Action, string> = {
  left: "Left",
  down: "Down",
  up: "Up",
  right: "Right",
  item: "Power-up",
};
const GLYPHS: Record<Action, string> = {
  left: "←",
  down: "↓",
  up: "↑",
  right: "→",
  item: "★",
};
/** The keys `keyLabel` shows as an arrow, which the pixel font cannot draw. */
const ARROW_KEY = /^Arrow(?:Left|Down|Up|Right)$/;
const sameKeys = (a: Prefs, b: Prefs) =>
  ACTIONS.every(
    (action) =>
      a.keys[action].length === b.keys[action].length &&
      a.keys[action].every((key, index) => key === b.keys[action][index]),
  );

interface KeyRow {
  action: Action;
  add: HTMLButtonElement;
  chips: HTMLElement;
}
function chipRenderer(
  { el, button, disposed, options, change, render }: Controls,
  stopCapture: () => void,
) {
  function keyChip(row: KeyRow, key: string, keeps: string | undefined) {
    const chip = el("span", "", "fm-settings-chip");
    chip.dataset.key = key;
    chip.append(
      el(
        "span",
        keyLabel(key),
        ARROW_KEY.test(key)
          ? "fm-settings-chip-label fm-settings-chip-arrow"
          : "fm-settings-chip-label",
      ),
    );
    if (key === keeps) return chip;
    const remove = button("×", "fm-settings-remove");
    remove.setAttribute(
      "aria-label",
      `Remove ${keyLabel(key)} from ${NAMES[row.action]}`,
    );
    remove.addEventListener("click", () => {
      if (disposed()) return;
      stopCapture();
      const now = options.prefs(),
        next = unbindKey(now, row.action, key);
      if (next === now) render();
      else change(next);
      // The chip is gone, and the focus with it.
      row.add.focus();
    });
    chip.append(remove);
    return chip;
  }

  return keyChip;
}
function renderKeyRow(
  controls: Controls,
  row: KeyRow,
  bound: readonly string[],
  active: boolean,
  keyChip: ReturnType<typeof chipRenderer>,
) {
  const { el } = controls;
  const keeps =
    COLUMN_ACTIONS.includes(row.action) && bound.length <= 1
      ? bound[0]
      : undefined;
  row.chips.replaceChildren(...bound.map((key) => keyChip(row, key, keeps)));
  if (bound.length === 0)
    row.chips.append(el("span", "NO KEY", "fm-settings-empty"));
  row.add.textContent = active ? "PRESS A KEY…" : "ADD KEY";
  row.add.setAttribute("aria-pressed", String(active));
}
export function createKeyEditor(
  controls: Controls,
  stopCalibration: (note: string) => void,
) {
  const { el, button, section, options, render, change, disposed } = controls;
  /** The action waiting for its next key. */
  let capturing: Action | undefined;
  let keysNote = "";
  const keys = section("Keys");
  const rows = ACTIONS.map((action) => {
    const row = el("div", "", "fm-settings-key-row"),
      name = el("span", "", "fm-settings-action"),
      glyph = el("span", GLYPHS[action], "fm-settings-glyph"),
      chips = el("span", "", "fm-settings-chips"),
      add = button("ADD KEY", "fm-settings-add");
    row.dataset.action = action;
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", `${NAMES[action]} keys`);
    glyph.setAttribute("aria-hidden", "true");
    name.append(glyph, NAMES[action].toUpperCase());
    add.setAttribute("aria-label", `Add a key for ${NAMES[action]}`);
    add.addEventListener("click", () => {
      if (disposed()) return;
      if (capturing === action) stopCapture();
      else startCapture(action);
      render();
    });
    row.append(name, chips, add);
    return { action, row, chips, add };
  });
  const keysStatus = el("p", "", "fm-settings-note");
  keysStatus.setAttribute("role", "status");
  const reset = button("RESET KEYS", "fm-settings-reset");
  reset.addEventListener("click", () => {
    if (disposed()) return;
    stopCapture();
    const prefs = options.prefs(),
      next = { ...prefs, keys: defaultPrefs().keys };
    if (sameKeys(prefs, next)) render();
    else change(next);
  });
  const keyRows = el("div", "", "fm-settings-keys");
  keyRows.append(...rows.map((entry) => entry.row));
  keys.append(
    keyRows,
    keysStatus,
    el(
      "p",
      "Both hands work: WASD and IJKL are the same four arrows.",
      "fm-settings-hint",
    ),
    reset,
  );

  function startCapture(action: Action): void {
    stopCalibration("");
    capturing = action;
    const bound = options.prefs().keys[action];
    keysNote =
      bound.length >= MAX_KEYS
        ? `Press a key for ${NAMES[action]}: it replaces ${keyLabel(bound[0]!)}. Esc cancels.`
        : `Press a key for ${NAMES[action]}. Esc cancels.`;
  }
  function stopCapture(note = ""): void {
    capturing = undefined;
    keysNote = note;
  }
  function capture(action: Action, key: string): void {
    const prefs = options.prefs();
    if (prefs.keys[action].includes(key)) {
      stopCapture();
      render();
      return;
    }
    const next = bindKey(prefs, action, key);
    if (next === prefs) {
      // Refused: the capture stays open for another key.
      const owner = actionOf(prefs, key);
      keysNote = owner
        ? `${keyLabel(key)} is the only key for ${NAMES[owner]}: give ${NAMES[owner]} another key first.`
        : "That key cannot be bound. Press another, or Esc to cancel.";
      render();
      return;
    }
    stopCapture();
    change(next);
  }
  const keyChip = chipRenderer(controls, stopCapture);
  function renderKeys(prefs: Prefs): void {
    for (const row of rows)
      renderKeyRow(
        controls,
        row,
        prefs.keys[row.action],
        capturing === row.action,
        keyChip,
      );
    keysStatus.textContent = keysNote;
    keysStatus.hidden = keysNote === "";
  }
  return {
    element: keys,
    render: renderKeys,
    stop: stopCapture,
    capture,
    get action() {
      return capturing;
    },
  };
}
