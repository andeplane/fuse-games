import { createLeadClock, ticksAhead, type Frame } from "fuse-netcode";
import { TILE, type WorldView } from "../engine/index.js";
import { createForward, createSmoother, ordersOf } from "./forward.js";
import type { View } from "../online/game.js";
import type { FrontRuntime } from "../online/runtime.js";
import { edgePan, PAN_SPEED } from "../render/camera.js";
import { drawAhead, probe, audio } from "./page.js";
import type { Board } from "./board.js";

function fit(
  { play, playScreen, field, canvas, hud, hint }: Board,
  world: WorldView,
) {
  // A phone's live match: the board is the whole screen (fuse-ui play-screen), the HUD floats over it.
  if (playScreen.mode() !== "off")
    return field.resize(
      play.clientWidth,
      play.clientHeight,
      devicePixelRatio || 1,
      world,
    );
  const width = play.getBoundingClientRect().width - 6;
  const top = canvas.getBoundingClientRect().top + scrollY;
  // A phone lays the panel over the board (`style.css`), so the board takes the screen below the top bar.
  const overlaid = getComputedStyle(hud.bottom).position === "absolute";
  const below = overlaid
    ? 0
    : hud.bottom.getBoundingClientRect().height +
      hint.getBoundingClientRect().height;
  const height = Math.max(
    160,
    innerHeight - top - below - (overlaid ? 16 : 30),
  );
  field.resize(width, height, devicePixelRatio || 1, world);
  // Whatever still hangs below the window (a wrapped key line, the page's own padding) comes off the board, so
  // the page does not scroll during a match.
  const over = (document.scrollingElement?.scrollHeight ?? 0) - innerHeight;
  if (over > 0 && height > 160)
    field.resize(
      width,
      Math.max(160, height - over),
      devicePixelRatio || 1,
      world,
    );
}

function motionPrediction(runtime: FrontRuntime) {
  // The battlefield alone is drawn ahead of the fold (`forward.ts`); the HUD and every sound read the folded world.
  const forward = createForward(),
    smoother = createSmoother(3 * TILE),
    leadClock = createLeadClock();

  function predictMotion(
    timing: NonNullable<ReturnType<typeof runtime.frameTiming>>,
    newer: Frame<View>,
    world: WorldView,
    now: number,
  ) {
    const room = runtime.roomState(),
      lead =
        drawAhead && room?.world && room.world.step === world.step
          ? forward(
              room,
              leadClock(ticksAhead(timing), newer.logTick, now),
              timing.revision ?? 0,
              runtime.pending(),
            )
          : undefined;
    const ahead =
      lead &&
      room?.world &&
      smoother.apply(
        lead,
        newer.matchId,
        timing.revision ?? 0,
        now,
        runtime.slot(),
        room.world.step,
        ordersOf(room.world),
      );
    return ahead;
  }

  function recordLeadProbe(
    ahead: ReturnType<typeof predictMotion>,
    world: WorldView,
    before: WorldView | undefined,
    t: number,
  ) {
    if (probe) {
      const seat = runtime.slot(),
        mine = (view: WorldView | undefined) =>
          view?.heroes.find((hero) => hero.seat === seat);
      const to = mine(ahead ? ahead.world : world),
        from = mine(ahead ? ahead.before : before) ?? to,
        part = ahead ? ahead.t : t;
      Reflect.set(window, "__leadProbe", {
        at: performance.now(),
        x: to && from && from.x + (to.x - from.x) * part,
        y: to && from && from.y + (to.y - from.y) * part,
      });
    }
  }

  return { predictMotion, recordLeadProbe };
}

function panAtEdge(
  { state, canvas, field, refresh }: Board,
  dt: number,
  world: WorldView,
) {
  if (state.hover && !state.drag) {
    const box = canvas.getBoundingClientRect();
    const dir = edgePan(state.hover.x, state.hover.y, box.width, box.height);
    if (dir.x || dir.y)
      field.pan(dir.x * PAN_SPEED * dt, dir.y * PAN_SPEED * dt, world);
    // While aiming, the area follows the ground under a still mouse as the camera moves.
    if (state.mode.kind === "aim") {
      state.cursor = field.tileAt(state.hover.x, state.hover.y, world);
      refresh();
    }
  }
}

// The battlefield draws every animation frame from the runtime's newest frames; `show` only runs the DOM around it.
export function startFrames(board: Board, runtime: FrontRuntime) {
  const { hint, hud, radar, field, state } = board;
  let last = performance.now();
  let raf = 0;
  const { predictMotion, recordLeadProbe } = motionPrediction(runtime);
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const timing = runtime.frameTiming();
    const newer = timing?.newer;
    if (!timing || !newer?.world || newer.stage === "lobby") {
      state.shown = undefined;
      return;
    }
    const world = newer.world;
    if (!state.shown) fit(board, world);
    if (world !== state.shown) radar.watch(world);
    state.shown = world;
    const older =
      timing.older?.world && timing.older.matchId === newer.matchId
        ? timing.older
        : undefined;
    const span = older ? newer.tick - older.tick : 0;
    const t =
      older && span > 0
        ? Math.min(1, Math.max(0, (timing.tick - older.tick) / span))
        : 1;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    panAtEdge(board, dt, world);
    const before = older?.world ?? undefined;
    const ahead = predictMotion(timing, newer, world, now);
    recordLeadProbe(ahead, world, before, t);
    if (ahead)
      field.draw(
        newer.matchId,
        ahead.world,
        ahead.before,
        ahead.t,
        runtime.slot(),
        now,
      );
    else field.draw(newer.matchId, world, before, t, runtime.slot(), now);
    const box = field.box(world);
    hud.cameraBox(box);
    audio.camera = box;
    audio.frame(newer.matchId, world);
  }
  raf = requestAnimationFrame(frame);
  const resized = () => state.shown && fit(board, state.shown);
  window.addEventListener("resize", resized);
  // The panel and the key line under the board change height as the match fills them in: the board refits.
  const reflow =
    typeof ResizeObserver === "function"
      ? new ResizeObserver(() => resized())
      : undefined;
  reflow?.observe(hud.bottom);
  reflow?.observe(hint);
  return {
    resized,
    stop: () => cancelAnimationFrame(raf),
    detach() {
      window.removeEventListener("resize", resized);
      reflow?.disconnect();
    },
  };
}
