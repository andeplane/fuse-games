import {
  PARTS,
  PART_KINDS,
  canRotate,
  FREE_WORKSHOP,
  getPuzzle,
  available,
  type Machine,
  type Part,
  type PartKind,
} from "../game/machine.js";
import { socketsFor, type LinkKind } from "../game/machine-links.js";
import { WIDTH, HEIGHT } from "./bench-board.js";
import { partIcon } from "./bench-art.js";
import { element, button, type BenchUI } from "./bench-ui.js";
import type { BenchState, BenchActions } from "./bench-state.js";

const statusText = {
  build: "Editing",
  running: "Running",
  failed: "Try again",
  solved: "Solved",
};
const linkNames: Record<LinkKind, string> = {
  wire: "Wire",
  rope: "Rope",
  belt: "Belt",
};

function feedback(
  state: BenchState,
  mode: Machine["mode"],
  part: Part | undefined,
) {
  const { announcement, editable, tool, link } = state;
  if (announcement) return announcement;
  if (!editable) return "Watching the machine.";
  if (mode === "failed") return "Rewind, adjust the parts and run again.";
  if (mode === "solved") return "Objective complete.";
  if (mode === "running") return "Machine in motion.";
  if (link)
    return (
      "Select a second part to attach the " +
      linkNames[link].toLowerCase() +
      "."
    );
  if (tool)
    return (
      PARTS[tool].name + " · " + PARTS[tool].hint + " Tap the board to place."
    );
  if (!part) return "Choose a part from the tray.";
  return (
    PARTS[part.kind].name +
    (part.fixed ? " · Fixed in place." : " · Drag or tap a destination.")
  );
}

function markTarget(machine: Machine, { boardFrame }: BenchUI) {
  const targets = getPuzzle(machine.puzzle).targets;
  const target =
    targets.length === 1
      ? machine.parts.find((part) => part.id === targets[0])
      : undefined;
  boardFrame.classList.toggle("if-single-target", Boolean(target));
  boardFrame.style.setProperty(
    "--catch-x",
    ((target?.x ?? WIDTH / 2) / WIDTH) * 100 + "%",
  );
  boardFrame.style.setProperty(
    "--catch-y",
    ((target?.y ?? HEIGHT / 2) / HEIGHT) * 100 + "%",
  );
}

export class BenchPanel {
  private linkKey = "";
  private palette = new Map<
    PartKind,
    { button: HTMLButtonElement; count: HTMLElement }
  >();

  constructor(
    private readonly ui: BenchUI,
    private readonly state: BenchState,
    private readonly actions: BenchActions,
  ) {}

  resetLinks() {
    this.linkKey = "";
  }
  buildPalette(m: Machine, choose: (kind: PartKind) => void) {
    const { pieces, anchors } = this.ui;
    const next = new Map<
      PartKind,
      { button: HTMLButtonElement; count: HTMLElement }
    >();
    pieces.replaceChildren();
    const stock = getPuzzle(m.puzzle).stock;
    for (const kind of PART_KINDS) {
      if (!stock[kind]) continue;
      const item = button("", () => choose(kind));
      item.className = "if-bench-part";
      item.setAttribute("aria-label", PARTS[kind].name);
      item.title = PARTS[kind].hint;
      const count = element("span", "if-bench-count"),
        name = element("span", "if-bench-part-name", PARTS[kind].name);
      item.append(partIcon(kind), name, count);
      pieces.append(item);
      next.set(kind, { button: item, count });
    }
    this.palette = next;
    const fixed = m.parts.filter((p) => p.fixed);
    anchors.hidden = !fixed.length || m.puzzle === FREE_WORKSHOP;
    anchors.replaceChildren();
    if (!anchors.hidden) {
      anchors.append(element("h3", "if-bench-tray-title", "Fixed parts"));
      const kinds = new Set(fixed.map((p) => p.kind));
      for (const kind of kinds) {
        const row = element("div", "if-bench-fixed");
        const description = element("div", "if-bench-fixed-copy");
        description.append(
          element("strong", "", PARTS[kind].name),
          element("p", "", PARTS[kind].hint),
        );
        row.append(partIcon(kind), description);
        anchors.append(row);
      }
    }
  }

  private renderLinks(m: Machine) {
    const { state, actions } = this;
    const { connections } = this.ui;
    const part = state.activePart();
    if (!state.building() || !part) {
      connections.hidden = true;
      this.linkKey = "";
      return;
    }
    const links = m.links.filter(
      (wire) => wire.a === part.id || wire.b === part.id,
    );
    const key = JSON.stringify([part.id, state.link, links]);
    if (key === this.linkKey) return;
    this.linkKey = key;
    connections.replaceChildren();
    for (const kind of socketsFor(part.kind)) {
      const start = button(
        state.link === kind
          ? "Cancel " + linkNames[kind]
          : "Attach " + linkNames[kind],
        () => {
          state.link = state.link === kind ? undefined : kind;
          state.announcement = "";
          actions.refresh();
          actions.focusBoard();
        },
      );
      start.setAttribute("aria-pressed", String(state.link === kind));
      connections.append(start);
    }
    for (const wire of links) {
      const other = m.parts.find(
        (p) => p.id === (wire.a === part.id ? wire.b : wire.a),
      );
      if (other)
        connections.append(
          button(
            "Detach " + linkNames[wire.kind] + " · " + PARTS[other.kind].name,
            () => actions.send({ type: "disconnect", ...wire }),
          ),
        );
    }
    connections.hidden = !connections.childElementCount;
  }

  private showTools(
    machine: Machine,
    part: Part | undefined,
    isBuild: boolean,
  ) {
    const { state } = this;
    const { tools, tray, undo, flip, remove, rotate } = this.ui;
    tools.hidden = !state.editable;
    tray.hidden = !state.editable;
    undo.disabled = !isBuild || !machine.undo.length;
    flip.disabled = !isBuild || !part || part.fixed;
    remove.disabled = flip.disabled;
    rotate.hidden = !part || !canRotate(part.kind);
    rotate.disabled = flip.disabled;
    for (const [kind, item] of this.palette) {
      const n = available(machine, kind);
      item.button.disabled = !isBuild || n <= 0;
      item.button.setAttribute("aria-pressed", String(kind === state.tool));
      const value = String(n);
      if (item.count.textContent !== value) item.count.textContent = value;
    }
  }
  update() {
    const { state, ui } = this;
    const { root, status, stateTag, run } = ui;
    const { machine } = state;
    if (!machine) return;
    const part = state.activePart(),
      isBuild = state.building(),
      mode = machine.mode;
    if (mode === "solved" && root.dataset.mode !== mode)
      markTarget(machine, ui);
    root.dataset.mode = mode;
    const nextStatus = feedback(state, mode, part);
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
    if (stateTag.textContent !== statusText[mode])
      stateTag.textContent = statusText[mode];
    run.hidden = !state.editable;
    const runText = mode === "build" ? "Run machine" : "Rewind";
    if (run.textContent !== runText) run.textContent = runText;
    run.disabled = mode === "solved";
    this.showTools(machine, part, isBuild);
    this.renderLinks(machine);
    if (mode !== "running") this.actions.redraw();
  }
}
