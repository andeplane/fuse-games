import { button, createDialog, elementsFor } from "fuse-ui";
import {
  DEFAULT_SORT,
  SORT_CHOICES,
  sortLabel,
  type SongSort,
} from "./song-sort.js";

const WORDS: Record<string, readonly [string, string]> = {
  pack: ["Pack order", "Reversed"],
  title: ["A → Z", "Z → A"],
  bpm: ["Slowest first", "Fastest first"],
};
const wordsFor = (key: string): readonly [string, string] =>
  WORDS[key] ?? ["Easiest first", "Hardest first"];
const write = (node: HTMLElement, text: string) => {
  if (node.textContent !== text) node.textContent = text;
};

interface OrderDialogOptions {
  document: Document;
  root: HTMLElement;
  canSort(): boolean;
  apply(sort: SongSort): void;
}

interface SortChoice {
  key: SongSort["key"];
  node: HTMLButtonElement;
}

function sortKey(
  event: KeyboardEvent,
  choices: readonly SortChoice[],
  sort: SongSort,
  apply: (next: SongSort) => void,
) {
  event.stopPropagation();
  const at = choices.findIndex((choice) => choice.node === event.target);
  switch (event.code) {
    case "ArrowUp":
    case "ArrowDown":
    case "KeyW":
    case "KeyS": {
      const by = event.code === "ArrowUp" || event.code === "KeyW" ? -1 : 1;
      const from = at < 0 ? choices.findIndex((c) => c.key === sort.key) : at;
      choices[(from + by + choices.length) % choices.length]!.node.focus();
      event.preventDefault();
      break;
    }
    case "ArrowLeft":
    case "ArrowRight":
      apply({
        ...sort,
        direction: event.code === "ArrowLeft" ? "asc" : "desc",
      });
      event.preventDefault();
      break;
    default:
  }
}

/** The sort button and its modal: the order of the carousel is this player's view, so it never leaves the picker. */
export function createSorter(options: OrderDialogOptions) {
  const { root } = options;
  const el = elementsFor(options.document);
  const push = (className: string) => button("", className, options.document);
  let sort: SongSort = DEFAULT_SORT;
  const trigger = push("fm-picker-sort");
  trigger.setAttribute("aria-haspopup", "dialog");
  const triggerLabel = el("span", "", "fm-picker-sort-label");
  trigger.append(el("span", "SORT", "fm-picker-sort-word"), triggerLabel);
  const shell = createDialog({
    title: "SORT SONGS",
    document: options.document,
    classes: { root: "fui-dialog fm-sort-dialog" },
  });
  const group = el("div", "", "fm-sort-options");
  group.setAttribute("role", "radiogroup");
  group.setAttribute("aria-label", "Sort songs by");
  const choices = SORT_CHOICES.map((choice) => {
    const node = push("fm-sort-option");
    node.setAttribute("role", "radio");
    node.textContent = choice.name;
    node.addEventListener("click", () => {
      if (sort.key !== choice.key) apply({ key: choice.key, direction: "asc" });
      close();
    });
    group.append(node);
    return { key: choice.key, node };
  });
  const directions = el("div", "", "fm-sort-directions");
  directions.setAttribute("role", "group");
  directions.setAttribute("aria-label", "Direction");
  const flips = (["asc", "desc"] as const).map((direction) => {
    const node = push("fm-sort-direction");
    node.addEventListener("click", () => apply({ ...sort, direction }));
    directions.append(node);
    return { direction, node };
  });
  shell.body.append(group, directions);
  root.append(shell.dialog);

  function show() {
    write(triggerLabel, sortLabel(sort));
    trigger.setAttribute(
      "aria-label",
      `Sort songs, now by ${SORT_CHOICES.find((c) => c.key === sort.key)?.name ?? ""}`,
    );
    for (const choice of choices) {
      const on = String(choice.key === sort.key);
      choice.node.setAttribute("aria-checked", on);
      choice.node.tabIndex = choice.key === sort.key ? 0 : -1;
    }
    const words = wordsFor(sort.key);
    flips.forEach((flip, index) => {
      write(
        flip.node,
        `${flip.direction === "asc" ? "↑" : "↓"} ${words[index]}`,
      );
      flip.node.setAttribute(
        "aria-pressed",
        String(flip.direction === sort.direction),
      );
    });
  }
  function apply(next: SongSort) {
    sort = next;
    options.apply(sort);
    show();
  }
  /** Whether the dialog was opened from the keyboard: only then does the focus go back to SORT when it closes. */
  let byKeyboard = false;
  function close() {
    if (shell.dialog.open) shell.dialog.close();
  }
  shell.dialog.addEventListener("close", () => {
    // After a mouse or a touch SORT is not left lit: Enter then starts the song, not SORT again.
    if (byKeyboard) trigger.focus();
    else trigger.blur();
  });
  trigger.addEventListener("click", (event) => {
    if (!options.canSort()) return;
    byKeyboard = event.detail === 0;
    show();
    const dialog = shell.dialog;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    choices.find((choice) => choice.key === sort.key)?.node.focus();
  });
  // The dialog owns every key while it is open: the carousel behind it must not turn.
  shell.dialog.addEventListener("keydown", (event) => {
    sortKey(event, choices, sort, apply);
  });
  show();
  return {
    button: trigger,
    close,
    current: () => sort,
    isOpen: () => shell.dialog.open,
  };
}
