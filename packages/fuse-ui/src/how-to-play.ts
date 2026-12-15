import { el } from "./dom.js";
import { browserTouchDevice } from "./touch-guard.js";

export interface ControlHint {
  keys: string;
  action: string;
}

/** Use the same control data as the running game's controls menu. */
export interface HowToPlayOptions {
  controlsTitle?: string;
  keycaps?: boolean;
  goal: string;
  controls: readonly ControlHint[];
  touchControls?: readonly ControlHint[];
  /** Put touch first on a coarse primary pointer unless a game knows the input in use. */
  touchFirst?: boolean;
  rules?: readonly string[];
  document?: Document;
}

export function createControlList(
  controls: readonly ControlHint[],
  document: Document,
  keyboard = true,
): HTMLElement {
  const list = el("dl", "", "fui-controls-list", document);
  for (const hint of controls) {
    const row = el("div", "", "fui-controls-row", document);
    const term = el("dt", "", "", document);
    term.append(el(keyboard ? "kbd" : "span", hint.keys, "", document));
    row.append(term, el("dd", hint.action, "", document));
    list.append(row);
  }
  return list;
}

/** Content only: the shared menu owns the dialog, scrolling, focus and Back/Escape. */
export function createHowToPlay(options: HowToPlayOptions): HTMLElement {
  const doc = options.document ?? document;
  const root = el("section", "", "fui-how-to-play", doc);
  if (options.goal)
    root.append(el("p", options.goal, "fui-controls-goal", doc));
  // Put the relevant instructions first in the reading order, including for screen readers.
  const touchFirst =
    options.touchFirst ??
    (doc.defaultView && browserTouchDevice(doc.defaultView).touch());
  const groups = [
    {
      title: options.controlsTitle ?? "Controls",
      rows: options.controls,
      keycaps: options.keycaps ?? true,
    },
    { title: "Touch controls", rows: options.touchControls, keycaps: false },
  ];
  if (touchFirst) groups.reverse();
  for (const { title, rows, keycaps } of groups)
    if (rows?.length)
      root.append(
        el("h3", title, "", doc),
        createControlList(rows, doc, keycaps),
      );
  if (options.rules?.length) {
    const list = el("ul", "", "", doc);
    for (const rule of options.rules) list.append(el("li", rule, "", doc));
    root.append(el("h3", "How it works", "", doc), list);
  }
  return root;
}
