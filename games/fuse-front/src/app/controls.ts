import {
  playtestInputBlocked,
  registerPlaytestInput,
} from "fuse-ui/playtest-input";
import type { FrontRuntime } from "../online/runtime.js";
import { keyAction } from "./hud-state.js";
import {
  IDLE,
  bodyAt,
  clickIntent,
  modeAfter,
  type Intent,
  isEnemy,
  pinchZoom,
  zoomAnchor,
} from "./targeting.js";
import { homeOf } from "./radar.js";
import { audio } from "./page.js";
import type { Board } from "./board.js";

/** Asks the runtime for what a click meant. */
function send(runtime: FrontRuntime, intent: Intent) {
  if (intent.kind === "move" || intent.kind === "attackMove")
    runtime[intent.kind](intent.x, intent.y, !!intent.queued);
  else if (intent.kind === "attack") {
    if (runtime.attack(intent.of, intent.id, !!intent.queued))
      audio.ui("confirm");
  } else if (intent.kind === "cast")
    runtime.cast(
      intent.slot,
      intent.x,
      intent.y,
      intent.target,
      !!intent.queued,
    );
  else if (intent.kind === "useItem")
    runtime.useItem(intent.slot, intent.x, intent.y);
}

function boardKey({ hud, state }: Board, event: KeyboardEvent) {
  const action = keyAction(event.key);
  if (!action) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("input, textarea, select, [contenteditable]")) return;
  // Shift+Tab and Tab on a focused control keep their focus navigation.
  if (
    action.kind === "fight" &&
    (event.shiftKey || target?.closest("button, a"))
  )
    return;
  // Escape with nothing on the board to close is the menu's (the shared top bar opens it, with Back to lobby).
  if (
    action.kind === "close" &&
    !hud.shop.open &&
    !hud.score.open &&
    state.mode.kind === "idle"
  )
    return;
  return action;
}

function moveCursor(
  { canvas, field, state, refresh }: Board,
  runtime: FrontRuntime,
  event: PointerEvent,
) {
  state.hover =
    event.pointerType === "mouse"
      ? { x: event.offsetX, y: event.offsetY }
      : undefined;
  if (state.hover && state.shown) {
    // The cursor marks an enemy it would attack, and the overlay follows it while aiming.
    state.cursor = field.tileAt(state.hover.x, state.hover.y, state.shown);
    const enemy =
      state.cursor &&
      bodyAt(state.shown, state.cursor, isEnemy(runtime.slot()));
    canvas.classList.toggle("ff-hostile", !!enemy);
    // The tile under the mouse, for browser smokes to read.
    canvas.dataset.tile = state.cursor
      ? `${state.cursor.x},${state.cursor.y}`
      : "";
    refresh();
  }
}

function handlePinch(
  { state, canvas }: Board,
  event: PointerEvent,
  zoomAt: (factor: number, x: number, y: number) => void,
) {
  if (state.touches.has(event.pointerId)) {
    const [a0, b0] = [...state.touches.values()];
    state.touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const [a1, b1] = [...state.touches.values()];
    const pinch = a0 && b0 && a1 && b1 && pinchZoom(a0, b0, a1, b1);
    if (state.touches.size > 1) {
      const box = canvas.getBoundingClientRect();
      // A third finger moving changes nothing between the first two.
      if (pinch && pinch.factor !== 1)
        zoomAt(pinch.factor, pinch.x - box.left, pinch.y - box.top);
      return true;
    }
  }
  return false;
}

function release(
  { state, field, hud, arm }: Board,
  runtime: FrontRuntime,
  event: PointerEvent,
) {
  state.touches.delete(event.pointerId);
  const was = state.drag;
  state.drag = undefined;
  if (!was || was.moved || !state.shown) return;
  const tile = field.tileAt(event.offsetX, event.offsetY, state.shown);
  if (!tile) return;
  // A click on an enemy attacks it and on the ground moves; armed, a left click attack-moves or casts the aimed
  // spell and a right click cancels (`targeting.ts`). Shift, or the HUD's QUEUE, queues the order behind the route.
  const intent = clickIntent(
    state.shown,
    runtime.slot(),
    state.mode,
    tile,
    event.button,
    event.shiftKey || hud.queueing,
  );
  if (intent.kind === "none") return;
  send(runtime, intent);
  arm(modeAfter(state.mode, intent));
}

function bindPointer(board: Board, runtime: FrontRuntime) {
  const { canvas, field, refresh, state } = board;
  // The wheel and a pinch zoom toward the pointer (`zoomAnchor`); the keys zoom about the centre.
  const zoomAt = (factor: number, x: number, y: number) => {
    if (!state.shown) return field.zoom(factor);
    const tile = field.tileAt(x, y, state.shown);
    field.zoom(
      factor,
      zoomAnchor(state.shown, runtime.slot(), field.follow, tile, x, y),
    );
  };
  canvas.addEventListener(
    "wheel",
    (event) => {
      if (playtestInputBlocked(document)) return;
      event.preventDefault();
      // Lines (Firefox) and pages count as many pixels.
      const pixels = event.deltaY * [1, 16, 400][event.deltaMode]!;
      zoomAt(Math.exp(-pixels * 0.0015), event.offsetX, event.offsetY);
    },
    { passive: false },
  );
  // A press that stays put is a MOVE order on release; one that travels drags the camera instead.
  canvas.addEventListener("pointerdown", (event) => {
    if (playtestInputBlocked(document)) return;
    event.preventDefault();
    canvas.setPointerCapture?.(event.pointerId);
    if (event.pointerType === "touch")
      state.touches.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });
    if (state.touches.size > 1) {
      state.drag = undefined;
      return;
    }
    state.drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
    };
  });
  canvas.addEventListener("pointermove", (event) => {
    moveCursor(board, runtime, event);
    if (handlePinch(board, event, zoomAt)) return;
    if (!state.drag || state.drag.id !== event.pointerId || !state.shown)
      return;
    const dx = event.clientX - state.drag.x,
      dy = event.clientY - state.drag.y;
    if (!state.drag.moved && Math.hypot(dx, dy) < 6) return;
    state.drag = {
      ...state.drag,
      x: event.clientX,
      y: event.clientY,
      moved: true,
    };
    field.pan(-dx, -dy, state.shown);
  });
  canvas.addEventListener("pointerup", (event) => {
    release(board, runtime, event);
  });
  canvas.addEventListener("pointercancel", (event) => {
    state.touches.delete(event.pointerId);
    state.drag = undefined;
  });
  canvas.addEventListener("pointerleave", () => {
    state.hover = state.cursor = undefined;
    canvas.classList.remove("ff-hostile");
    refresh();
  });
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
}

/** Match-local pointer, shortcut and playtest handlers. */
export function bindControls(
  board: Board,
  runtime: FrontRuntime,
  results: { readonly open: boolean },
) {
  const { hud, radar, field, arm, state } = board;
  bindPointer(board, runtime);
  /** Centres the camera on a point in tiles, if there is one. */
  const jump = (at: { x: number; y: number } | undefined) =>
    at &&
    state.shown &&
    field.lookAt(
      at.x / state.shown.width,
      at.y / state.shown.height,
      state.shown,
    );
  const hideScore = () => hud.showScore(false);
  const keyDown = (event: KeyboardEvent) => {
    // Results, dialogs and the playtest reporter keep the keyboard.
    if (
      !state.shown ||
      event.repeat ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      playtestInputBlocked(document) ||
      document.querySelector("dialog[open]") ||
      results.open
    )
      return;
    const action = boardKey(board, event);
    if (!action) return;
    // Also keeps Space from re-pressing a focused HUD button.
    event.preventDefault();
    switch (action.kind) {
      case "recentre":
        field.follow = true;
        break;
      case "zoom":
        field.zoom(action.factor);
        break;
      case "home":
        jump(homeOf(state.shown, runtime.slot()));
        break;
      case "fight":
        jump(radar.fight(state.shown, runtime.slot()));
        break;
      case "close":
        hud.shop.close();
        hideScore();
        arm(IDLE);
        break;
      case "score":
        hud.showScore(true);
        break;
      case "attackMove":
        hud.actions.attackMove();
        break;
      case "shop":
        hud.toggleShop();
        break;
      case "item":
        hud.actions.useItem(action.slot);
        break;
      case "cast":
        hud.actions.cast(action.slot, event.shiftKey);
        break;
    }
  };
  // The scoreboard shows only while ` is held. A window may lose focus before keyup.
  const keyUp = (event: KeyboardEvent) => {
    if (keyAction(event.key)?.kind === "score") hideScore();
  };
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  const stopPlaytestInput = registerPlaytestInput(document, {
    cancel: () => {
      hideScore();
      state.drag = undefined;
      state.touches.clear();
      state.hover = state.cursor = undefined;
      arm(IDLE);
    },
  });
  window.addEventListener("blur", hideScore);
  return {
    stopPlaytestInput,
    detach() {
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", hideScore);
    },
  };
}
