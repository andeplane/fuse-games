import { WIDTH, HEIGHT } from "./bench-board.js";
import type { BenchActions, BenchState } from "./bench-state.js";

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
export function button(label: string, action: () => void, primary = false) {
  const node = element(
    "button",
    primary ? "fui-button fui-button-primary" : "fui-button",
    label,
  );
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

export function buildBench(state: BenchState, actions: BenchActions) {
  const root = element("section", "if-bench");
  root.setAttribute("aria-label", "Workshop");
  const head = element("header", "if-bench-head");
  const heading = element("div", "if-bench-heading"),
    label = element("span", "if-bench-index"),
    title = element("h2", "if-bench-title"),
    goal = element("p", "if-bench-goal");
  const headingRow = element("div", "if-bench-heading-row");
  headingRow.append(label, title);
  heading.append(headingRow, goal);
  const stateTag = element("span", "if-bench-status");
  const run = button(
    "Run machine",
    () => {
      if (state.machine && state.editable)
        actions.send({
          type: state.machine.mode === "build" ? "run" : "rewind",
        });
    },
    true,
  );
  run.classList.add("if-bench-run");
  const buttons = element("div", "if-bench-actions");
  buttons.append(stateTag, run);
  head.append(heading, buttons);
  const layout = element("div", "if-bench-layout");
  const surface = element("div", "if-bench-surface");
  const canvas = element("canvas", "if-bench-board");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "group");
  canvas.setAttribute("aria-label", "Machine workbench");
  canvas.textContent =
    "Use the workbench arrow keys to move the cursor. Enter selects, places or moves a part.";
  const status = element("p", "if-bench-feedback");
  status.setAttribute("role", "status");
  const foot = element("div", "if-bench-foot");
  const tools = element("div", "if-bench-tools");
  const undo = button("Undo", () => actions.send({ type: "undo" }));
  const rotate = button("Rotate", () => actions.actOnPart("rotate"));
  rotate.title = "Rotate (R)";
  const flip = button("Flip", () => actions.actOnPart("flip"));
  const remove = button("Remove", () => actions.actOnPart("remove"));
  undo.title = "Undo (Cmd/Ctrl+Z)";
  flip.title = "Flip (F)";
  remove.title = "Remove (Delete)";
  tools.append(undo, rotate, flip, remove);
  foot.append(status, tools);
  const connections = element("div", "if-bench-links");
  connections.hidden = true;
  const boardFrame = element("div", "if-board-frame");
  boardFrame.append(canvas);
  surface.append(boardFrame, foot, connections);
  const tray = element("aside", "if-bench-tray");
  tray.setAttribute("aria-label", "Parts tray");
  const trayTitle = element("h3", "if-bench-tray-title", "Parts tray");
  const pieces = element("div", "if-bench-parts");
  const anchors = element("div", "if-bench-anchors");
  tray.append(trayTitle, pieces, anchors);
  layout.append(surface, tray);
  root.append(head, layout);

  return {
    root,
    label,
    title,
    goal,
    stateTag,
    run,
    canvas,
    status,
    tools,
    undo,
    rotate,
    flip,
    remove,
    connections,
    boardFrame,
    tray,
    pieces,
    anchors,
  };
}

export type BenchUI = ReturnType<typeof buildBench>;
