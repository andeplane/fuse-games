import {
  button,
  createBackButton,
  createControlList,
  createHowToPlay,
  el,
} from "fuse-ui";
import { paint, unitIcons } from "./art.js";
import {
  DEVICE_CONTROLS,
  DEVICE_NAMES,
  GOAL,
  HOLD_TO_FLAP,
  RULES,
  TOUCH_CONTROLS,
  UNITS,
  WINS,
} from "./guide.js";
import { loadManifest } from "./icon-sheets.js";
import { ART_URL } from "./page-services.js";

/**
 * The whole guide, as fresh nodes: the goal, controls, ways to win, units and rules. The
 * lobby's own dialog and the shared main menu's How to play each show their own copy. The unit pictures are painted
 * as soon as the art manifest is in.
 */
export function guideNodes(): HTMLElement[] {
  const list = (rows: readonly { name: string; how: string }[]) => {
    const items = el("dl", "", "kf-how-list");
    for (const row of rows) items.append(el("dt", row.name), el("dd", row.how));
    return items;
  };
  const units = el("div", "", "kf-how-units");
  const icons: { art: (typeof UNITS)[number]["art"]; slot: HTMLElement }[] = [];
  for (const unit of UNITS) {
    const row = el("article", "", "kf-how-unit"),
      icon = el("i", "", "kf-how-icon"),
      text = el("div");
    icon.setAttribute("aria-hidden", "true");
    text.append(
      el("strong", unit.name),
      el("p", `Can: ${unit.can}`),
      el("p", `Cannot: ${unit.cannot}`, "kf-how-cannot"),
    );
    row.append(icon, text);
    units.append(row);
    icons.push({ art: unit.art, slot: icon });
  }
  void loadManifest().then((art) => {
    const drawn = unitIcons(art, ART_URL, 0, 48);
    for (const { art: name, slot } of icons)
      if (!slot.style.backgroundImage) paint(slot, drawn[name]);
  });
  return [
    createHowToPlay({
      goal: GOAL,
      controlsTitle: DEVICE_NAMES.keys,
      controls: DEVICE_CONTROLS.keys,
      touchControls: TOUCH_CONTROLS,
    }),
    el("h3", DEVICE_NAMES.pad),
    createControlList(DEVICE_CONTROLS.pad, document),
    el("h3", HOLD_TO_FLAP.label),
    el("p", HOLD_TO_FLAP.how, "kf-how-goal"),
    el("h3", "THREE WAYS TO WIN"),
    list(WINS),
    el("h3", "THE UNITS"),
    units,
    ...RULES.flatMap((section) => {
      const lines = el("ul", "", "kf-how-rules");
      lines.append(...section.lines.map((line) => el("li", line)));
      return [el("h3", section.title), lines];
    }),
  ];
} /**
 * How to play: a button for the lobby that opens the whole guide in a dialog (Escape or Back shuts it).
 * `#how-to-play` in the address opens it on load.
 */
export function howToPlay(): HTMLElement {
  const open = button("HOW TO PLAY", "kf-how-open"),
    dialog = el("dialog", "", "fui-dialog kf-how"),
    bar = el("div", "", "fui-dialog-bar"),
    title = el("h2", "HOW TO PLAY", "fui-dialog-title kf-how-title"),
    close = createBackButton({ className: "fui-dialog-back" }),
    body = el("div", "", "fui-dialog-body kf-how-body");
  title.id = "kf-how-title";
  dialog.setAttribute("aria-labelledby", title.id);
  open.setAttribute("aria-haspopup", "dialog");
  bar.append(close, title);
  body.append(...guideNodes());
  dialog.append(bar, body);
  const show = () => {
    if (dialog.open) return;
    dialog.showModal();
    close.focus();
  };
  open.onclick = show;
  close.onclick = () => dialog.close();
  // A click on the backdrop (outside the panel) closes it as well.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    if (location.hash === "#how-to-play")
      history.replaceState(null, "", location.pathname + location.search);
    open.focus();
  });
  const wrap = el("div", "", "kf-how-entry");
  wrap.append(open, dialog);
  if (location.hash === "#how-to-play") queueMicrotask(show);
  return wrap;
}
