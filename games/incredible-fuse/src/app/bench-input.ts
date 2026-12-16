import { localPoint, stageBox } from "fuse-ui";
import { partSize } from "../game/machine.js";
import { canLink, canonicalLink } from "../game/machine-links.js";
import {
  WIDTH,
  HEIGHT,
  type BoardPoint,
  type WorkbenchView,
} from "./bench-board.js";
import type { BenchState, BenchActions } from "./bench-state.js";
import type { BenchUI } from "./bench-ui.js";

export function workbenchView({
  canvas,
  boardFrame,
}: BenchUI): WorkbenchView | undefined {
  if (!canvas.ownerDocument.documentElement.hasAttribute("data-fui-play"))
    return;
  const whole = stageBox(canvas);
  const frame = stageBox(boardFrame);
  const width = whole.right - whole.left;
  const height = whole.bottom - whole.top;
  const board = {
    x: frame.left - whole.left,
    y: frame.top - whole.top,
    width: frame.right - frame.left,
    height: frame.bottom - frame.top,
  };
  if (!width || !height || !board.width || !board.height) return;
  return { width, height, board };
}

interface Input {
  state: BenchState;
  actions: BenchActions;
  ui: BenchUI;
}

function hit(state: BenchState, p: BoardPoint) {
  if (!state.machine) return;
  return [...state.machine.parts].reverse().find((part) => {
    const def = partSize(part),
      slop = 3;
    return (
      Math.abs(part.x - p.x) <= def.width / 2 + slop &&
      Math.abs(part.y - p.y) <= def.height / 2 + slop
    );
  });
}

function interact({ state, actions }: Input, p: BoardPoint) {
  if (!state.machine || !state.building()) return;
  state.announcement = "";
  const target = hit(state, p);
  if (state.tool) {
    if (actions.send({ type: "place", kind: state.tool, x: p.x, y: p.y }))
      state.tool = undefined;
  } else if (state.link && state.selected !== undefined) {
    if (!target || target.id === state.selected) {
      state.announcement = "Choose another compatible part.";
    } else {
      const wire = canonicalLink(state.link, state.selected, target.id);
      if (canLink(state.machine.parts, state.machine.links, wire)) {
        if (actions.send({ type: "connect", ...wire })) state.link = undefined;
      } else state.announcement = "Those sockets cannot take this connection.";
    }
  } else if (target) {
    state.selected = target.id;
  } else if (state.selected !== undefined && !state.activePart()?.fixed) {
    actions.send({ type: "move", id: state.selected, x: p.x, y: p.y });
  } else state.selected = undefined;
  actions.refresh();
}

function boardPoint(
  ui: BenchUI,
  e: PointerEvent,
): { point: BoardPoint; inside: boolean } {
  const r = localPoint(ui.canvas, e.clientX, e.clientY);
  const board = workbenchView(ui)?.board ?? {
    x: 0,
    y: 0,
    width: r.width,
    height: r.height,
  };
  const x = ((r.x - board.x) * WIDTH) / board.width;
  const y = ((r.y - board.y) * HEIGHT) / board.height;
  return {
    point: {
      x: Math.max(0, Math.min(WIDTH, Math.round(x))),
      y: Math.max(0, Math.min(HEIGHT, Math.round(y))),
    },
    inside: x >= 0 && x <= WIDTH && y >= 0 && y <= HEIGHT,
  };
}

function press(input: Input, e: PointerEvent) {
  const { state, actions, ui } = input;
  const { canvas } = ui;
  if (!e.isPrimary || e.button !== 0 || !state.building()) return;
  const { point: p, inside } = boardPoint(ui, e);
  if (!inside) return;
  state.cursor = p;
  state.keyboardMove = false;
  state.cursorVisible = false;
  state.announcement = "";
  actions.focusBoard();
  const target = hit(state, p);
  if (!state.tool && !state.link && target && !target.fixed) {
    state.selected = target.id;
    state.drag = {
      id: target.id,
      pointer: e.pointerId,
      start: p,
      offset: { x: target.x - p.x, y: target.y - p.y },
      moved: false,
    };
  } else state.drag = undefined;
  canvas.setPointerCapture(e.pointerId);
  actions.refresh();
}
function hover({ state, actions, ui }: Input, e: PointerEvent) {
  if (!e.isPrimary || !state.building()) return;
  const { point: p, inside } = boardPoint(ui, e);
  state.cursor = p;
  if (state.drag && e.pointerId === state.drag.pointer) {
    state.cursor = {
      x: p.x + state.drag.offset.x,
      y: p.y + state.drag.offset.y,
    };
    if (Math.hypot(p.x - state.drag.start.x, p.y - state.drag.start.y) > 3)
      state.drag.moved = true;
    state.cursorVisible = state.drag.moved;
  } else
    state.cursorVisible =
      inside && e.pointerType === "mouse" && Boolean(state.tool || state.link);
  actions.redraw();
}
function release(input: Input, e: PointerEvent) {
  const { state, actions, ui } = input;
  const { canvas } = ui;
  if (!e.isPrimary || e.button !== 0 || !canvas.hasPointerCapture(e.pointerId))
    return;
  const { point: p, inside } = boardPoint(ui, e);
  const held = state.drag;
  state.drag = undefined;
  canvas.releasePointerCapture(e.pointerId);
  state.cursorVisible = false;
  if (!inside || !state.building()) {
    actions.refresh();
    return;
  }
  if (held?.moved) {
    actions.send({
      type: "move",
      id: held.id,
      x: p.x + held.offset.x,
      y: p.y + held.offset.y,
    });
    actions.refresh();
  } else interact(input, p);
}

function installPointer(input: Input) {
  const { state, actions, ui } = input;
  const { canvas } = ui;
  canvas.addEventListener("pointerdown", (e) => press(input, e));
  canvas.addEventListener("pointermove", (e) => hover(input, e));
  canvas.addEventListener("pointerup", (e) => release(input, e));
  canvas.addEventListener("pointercancel", () => {
    state.drag = undefined;
    state.cursorVisible = false;
    actions.redraw();
  });
  canvas.addEventListener("pointerleave", () => {
    if (!state.drag) {
      state.cursorVisible = false;
      actions.redraw();
    }
  });
}

function moveCursor(
  { state, actions, ui: { canvas } }: Input,
  e: KeyboardEvent,
): boolean {
  const step = e.shiftKey ? 1 : 8;
  const deltas: Record<string, BoardPoint> = {
    ArrowLeft: { x: -step, y: 0 },
    ArrowRight: { x: step, y: 0 },
    ArrowUp: { x: 0, y: -step },
    ArrowDown: { x: 0, y: step },
  };
  const delta = deltas[e.key];
  if (!delta) return false;
  e.preventDefault();
  state.keyboardMove = Boolean(
    state.activePart() &&
    !state.activePart()?.fixed &&
    !state.tool &&
    !state.link,
  );
  state.cursor = {
    x: Math.max(0, Math.min(WIDTH, state.cursor.x + delta.x)),
    y: Math.max(0, Math.min(HEIGHT, state.cursor.y + delta.y)),
  };
  state.cursorVisible = true;
  canvas.setAttribute(
    "aria-description",
    "Cursor " + state.cursor.x + ", " + state.cursor.y,
  );
  actions.redraw();
  return true;
}

function confirm(input: Input) {
  const { state, actions } = input;
  if (state.keyboardMove && state.selected !== undefined) {
    if (actions.send({ type: "move", id: state.selected, ...state.cursor }))
      state.keyboardMove = false;
  } else interact(input, state.cursor);
}

function partShortcuts(
  { state, actions, ui: { rotate } }: Input,
  e: KeyboardEvent,
) {
  if (e.key.toLowerCase() === "r" && state.activePart() && !rotate.hidden) {
    e.preventDefault();
    if (!e.repeat) actions.actOnPart("rotate");
  }
  if (e.key.toLowerCase() === "f") {
    e.preventDefault();
    if (!e.repeat) actions.actOnPart("flip");
  }
  if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    if (!e.repeat) actions.actOnPart("remove");
  }
}
function editPart(input: Input, e: KeyboardEvent) {
  const { state, actions } = input;
  if (e.key === "Enter") {
    e.preventDefault();
    if (!e.repeat) confirm(input);
  }
  partShortcuts(input, e);
  if (
    e.key === "Escape" &&
    (state.selected !== undefined || state.tool || state.link)
  ) {
    e.preventDefault();
    e.stopPropagation();
    state.resetSelection();
    state.cursorVisible = false;
    actions.refresh();
  }
}

function acceptsInput(state: BenchState, e: KeyboardEvent) {
  return Boolean(
    state.editable &&
    state.machine &&
    !e.altKey &&
    !document.querySelector("dialog[open]"),
  );
}
function keyboardShortcut(
  { actions, ui: { canvas, run } }: Input,
  e: KeyboardEvent,
) {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
    e.preventDefault();
    if (!e.repeat) actions.send({ type: "undo" });
    return true;
  }
  if (e.target !== canvas || e.ctrlKey || e.metaKey) return true;
  if (e.key === " ") {
    e.preventDefault();
    if (!e.repeat && !run.disabled) run.click();
    return true;
  }
  return false;
}

export function installInput(input: Input) {
  installPointer(input);
  input.ui.root.addEventListener("keydown", (e) => {
    const { state } = input;
    if (!acceptsInput(state, e) || keyboardShortcut(input, e)) return;

    if (!state.building()) return;
    if (!moveCursor(input, e)) editPart(input, e);
  });
}
