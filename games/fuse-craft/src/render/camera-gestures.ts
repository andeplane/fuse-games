import type { createCameraModel } from "./camera.js";
interface CameraControl {
  viewport: HTMLElement;
  svg: SVGSVGElement;
  model: Pick<ReturnType<typeof createCameraModel>, "pan" | "zoom">;
  blocked(): boolean;
  refresh(): void;
}

function release(viewport: HTMLElement, id: number) {
  if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
}

function wheelZoom({ viewport, blocked, model, refresh }: CameraControl) {
  function wheel(event: WheelEvent) {
    if (blocked()) return;
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    const unit =
      event.deltaMode === 1
        ? 16
        : event.deltaMode === 2
          ? viewport.clientHeight
          : 1;
    model.zoom(
      Math.exp(-Math.max(-400, Math.min(400, event.deltaY * unit)) * 0.0015),
      { x: event.clientX - rect.left, y: event.clientY - rect.top },
    );
    refresh();
  }

  return wheel;
}

function touchZoom({ viewport, model, refresh }: CameraControl) {
  const touches = new Map<number, { x: number; y: number }>();
  let pinch: { x: number; y: number; distance: number } | null = null;

  function touchPair() {
    const [a, b] = [...touches.values()];
    return a && b
      ? {
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        }
      : null;
  }
  function pinchMove(event: PointerEvent) {
    if (touches.has(event.pointerId)) {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const next = touchPair();
      if (pinch && next) {
        const rect = viewport.getBoundingClientRect();
        model.zoom(next.distance / pinch.distance, {
          x: pinch.x - rect.left,
          y: pinch.y - rect.top,
        });
        model.pan(next.x - pinch.x, next.y - pinch.y);
        pinch = next;
        event.preventDefault();
        refresh();
        return true;
      }
    }

    return false;
  }

  return {
    pinchMove,
    keys: () => touches.keys(),
    clear() {
      touches.clear();
      pinch = null;
    },
    add(event: PointerEvent) {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touches.size <= 1) return false;
      pinch = touchPair();
      return true;
    },
    remove(id: number) {
      if (!touches.delete(id) || !pinch) return false;
      pinch = touchPair();
      return true;
    },
    single: () => (pinch ? undefined : [...touches.entries()][0]),
  };
}
interface Drag {
  id: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  dragged: boolean;
  panOnly: boolean;
}
const DRAG_THRESHOLD_PX = 6;
function panDrag(
  { viewport, model, refresh }: CameraControl,
  gesture: Drag | null,
  event: PointerEvent,
) {
  if (!gesture || gesture.id !== event.pointerId) return;
  if (
    !gesture.dragged &&
    Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) <
      DRAG_THRESHOLD_PX
  )
    return;
  if (!gesture.dragged) {
    gesture.dragged = true;
    viewport.setPointerCapture(event.pointerId);
    viewport.classList.add("is-panning");
  }
  model.pan(event.clientX - gesture.x, event.clientY - gesture.y);
  gesture.x = event.clientX;
  gesture.y = event.clientY;
  event.preventDefault();
  refresh();
}

function clickGuard(blocked: () => boolean) {
  let suppressClick = false;
  function click(event: MouseEvent) {
    if (blocked()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (!suppressClick && event.button !== 2 && !event.ctrlKey) return;
    suppressClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function contextMenu(event: MouseEvent) {
    event.preventDefault();
  }
  return {
    click,
    contextMenu,
    suppress(on: boolean) {
      suppressClick = on;
    },
  };
}

interface GestureState {
  gesture: Drag | null;
  touch: ReturnType<typeof touchZoom>;
  clicks: ReturnType<typeof clickGuard>;
}
function pressPointer(
  { viewport, svg, blocked }: CameraControl,
  state: GestureState,
  event: PointerEvent,
) {
  const { clicks, touch } = state;
  if (blocked()) return;
  if (event.button !== 0 && event.button !== 2) return;
  const panOnly = event.button === 2 || event.ctrlKey;
  if (event.pointerType === "touch") {
    if (touch.add(event)) {
      clicks.suppress(true);
      viewport.setPointerCapture(event.pointerId);
      if (state.gesture) viewport.setPointerCapture(state.gesture.id);
      state.gesture = null;
      return;
    }
  } else if (!event.isPrimary) return;
  clicks.suppress(panOnly);
  state.gesture = {
    id: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    dragged: false,
    panOnly,
  };
  if (panOnly) {
    event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
  }
  svg.focus({ preventScroll: true });
}

function liftPointer(
  { viewport }: CameraControl,
  state: GestureState,
  event: PointerEvent,
) {
  const { clicks, touch } = state;
  if (touch.remove(event.pointerId)) {
    release(viewport, event.pointerId);
    const remaining = touch.single();
    if (remaining) {
      const [id, point] = remaining;
      state.gesture = {
        id,
        startX: point.x,
        startY: point.y,
        x: point.x,
        y: point.y,
        dragged: true,
        panOnly: false,
      };
    }
    clicks.suppress(true);
    return;
  }
  if (!state.gesture || state.gesture.id !== event.pointerId) return;
  clicks.suppress(state.gesture.dragged || state.gesture.panOnly);
  state.gesture = null;
  viewport.classList.remove("is-panning");
  release(viewport, event.pointerId);
}
export function cameraGestures(control: CameraControl) {
  const { viewport } = control;
  const clicks = clickGuard(control.blocked);
  const touch = touchZoom(control);
  const state: GestureState = { touch, clicks, gesture: null };
  const down = (event: PointerEvent) => pressPointer(control, state, event);
  const up = (event: PointerEvent) => liftPointer(control, state, event);
  function cancel() {
    for (const id of touch.keys()) release(viewport, id);
    if (state.gesture) release(viewport, state.gesture.id);
    touch.clear();
    state.gesture = null;
    clicks.suppress(true);
    viewport.classList.remove("is-panning");
  }
  function move(event: PointerEvent) {
    // A mouse can leave the viewport before crossing the drag threshold.
    // Its release then happens outside our listeners, so hover must cancel it.
    if (event.pointerType !== "touch" && event.buttons === 0 && state.gesture) {
      up(event);
      return;
    }

    if (!touch.pinchMove(event)) panDrag(control, state.gesture, event);
  }
  return {
    down,
    up,
    click: clicks.click,
    contextMenu: clicks.contextMenu,
    wheel: wheelZoom(control),
    move,
    cancel,
    dispose() {
      if (state.gesture) release(viewport, state.gesture.id);
      for (const id of touch.keys()) {
        release(viewport, id);
      }
      touch.clear();
      state.gesture = null;
    },
  };
}
