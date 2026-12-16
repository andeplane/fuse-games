import { GamepadInput, browserGamepads } from "fuse-ui/gamepad";
import { createLeadClock, ticksAhead } from "fuse-netcode";
import { botInput } from "../engine/index.js";
import type { WorldView } from "../engine/view.js";
import type { FuseVolleyRuntime } from "../online/runtime.js";
import type { Cue } from "../render/cues.js";
import { createScene } from "../render/scene.js";
import { browserImages, loadArt } from "./art.js";
import {
  blendViews,
  createCueLatch,
  createSmoother,
  forward,
  forwardInputs,
  memoBot,
} from "./forward.js";
import { gamepadBits } from "./gamepad.js";
import { type Model, type Viewer } from "./presenter.js";
import type { Page } from "./page.js";
import type { RoomContext } from "./room-context.js";
import type { RoomScreens } from "./room-screen.js";

type FrameRuntime = Pick<
  FuseVolleyRuntime,
  "frameTiming" | "roomState" | "heldNow"
>;
function predict(
  runtime: FrameRuntime,
  now: number,
  viewer: Viewer,
  model: Model | undefined,
  drawAhead: boolean,
  motion: Motion,
): WorldView | undefined {
  const { smoother, leadClock, drawBot } = motion;
  const timing = runtime.frameTiming();
  const newer = timing?.newer.world;
  if (!timing || !newer) return undefined;
  const state = runtime.roomState();
  const local = model?.localSlot ?? -1,
    revision = timing.revision ?? 0;
  if (
    drawAhead &&
    state?.world &&
    state.world.step === newer.step &&
    state.stage !== "lobby"
  ) {
    const world = state.world,
      ahead = leadClock(ticksAhead(timing), timing.newer.logTick, now);
    motion.traced = { ahead, tick: timing.newer.tick, forward: true };
    return smoother.apply(
      forward(
        world,
        ahead,
        forwardInputs(state, viewer.me, runtime.heldNow, drawBot(revision)),
      ),
      revision,
      newer.step,
      world.blobs.map((blob) => state.held[blob.id] ?? 0),
      now,
      local,
    );
  }
  motion.traced = { ahead: -1, tick: timing.newer.tick, forward: false };
  const older = timing.older?.world;
  const span = timing.older ? timing.newer.tick - timing.older.tick : 0;
  const view =
    older && span > 0
      ? blendViews(older, newer, (timing.tick - timing.older!.tick) / span)
      : newer;
  // A tick behind, only a rollback can move what is drawn: hide that the same way.
  return smoother.apply(view, revision, newer.step, [], now, local);
}

function motionState() {
  return {
    smoother: createSmoother(),
    leadClock: createLeadClock(),
    drawBot: memoBot(botInput),
    traced: { ahead: 0, tick: 0, forward: false },
  };
}
type Motion = ReturnType<typeof motionState>;

function controllerCues() {
  let felt = -1;
  /** A phone controller draws nothing, but still feels its own touches: read off the hit counter as the scene does. */
  const feel = (view: WorldView): readonly Cue[] => {
    const was = felt;
    felt = view.hitCounter;
    return was !== -1 && was !== view.hitCounter && view.lastTouch !== -1
      ? [
          {
            kind: "hit",
            side: view.lastTouch,
            slot: -1,
            x: 0,
            y: 0,
            speed: 0,
            touches: 0,
          },
        ]
      : [];
  };
  return feel;
}

function playCues(
  ui: RoomScreens,
  sfx: ReturnType<Page["createSounds"]>,
  cues: readonly Cue[],
  model: Model | undefined,
) {
  const { stage, controller } = ui;
  const localSide = model?.localSide ?? -1;
  for (const cue of cues) {
    if (!stage.hidden) sfx.play(cue);
    // A phone feels its own side's touches: it cannot tell which teammate touched without drawing.
    if (cue.kind === "hit" && cue.side === localSide && !controller.hidden)
      navigator.vibrate?.(12);
  }
}

export function startFrames(
  page: Page,
  { viewer, state, readRuntime }: RoomContext,
  ui: RoomScreens,
  sfx: ReturnType<Page["createSounds"]>,
) {
  const { canvas, fullCourt, controls, menu, modalOpen, stage, controller } =
    ui;
  const { drawAhead, probe, trace } = page;
  // ---- drawing: the newest folded world played forward to the clock, once per animation frame ----
  const scene = createScene(canvas, {
    fullCourt,
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    art: loadArt(import.meta.env.BASE_URL, browserImages),
  });
  const motion = motionState();
  const gamepads = new GamepadInput(
    browserGamepads(navigator),
    gamepadBits,
    (bits) => controls.hold("gamepad", bits),
  );
  const latch = createCueLatch();
  const feel = controllerCues();
  function recordPlayerProbe(view: WorldView, local: number) {
    if (probe) {
      const mine = view.blobs[local];
      Reflect.set(window, "__fuseVolleyProbe", {
        at: performance.now(),
        step: view.step,
        x: mine?.x,
        y: mine?.y,
      });
    }
  }

  function recordBallTrace(view: WorldView, now: number) {
    if (trace) {
      trace.push({
        t: now,
        bx: view.ball.x,
        by: view.ball.y,
        x0: view.blobs[0]?.x ?? 0,
        x1: view.blobs[1]?.x ?? 0,
        y0: view.blobs[0]?.y ?? 0,
        y1: view.blobs[1]?.y ?? 0,
        ...motion.traced,
      });
      if (trace.length > 1200) trace.splice(0, trace.length - 1200);
    }
  }

  const frame = (now: number) => {
    // Asked first, so one bad frame cannot stop the drawing for good.
    requestAnimationFrame(frame);
    gamepads.poll(
      !menu.isOpen() && !modalOpen() && !document.hidden && !state.over,
    );
    const drawn =
        stage.hidden && controller.hidden
          ? undefined
          : predict(readRuntime(), now, viewer, state.model, drawAhead, motion),
      view =
        drawn && latch(drawn, readRuntime().frameTiming()?.newer.matchId ?? "");
    if (view) {
      const local = state.model?.localSlot ?? -1;
      recordPlayerProbe(view, local);
      recordBallTrace(view, now);
      const cues = stage.hidden
        ? feel(view)
        : scene.draw(
            view,
            now,
            local,
            state.model?.names,
            state.model?.tags,
            state.outcome?.world ?? null,
          );
      playCues(ui, sfx, cues, state.model);
    }
  };
  requestAnimationFrame(frame);
  return { scene, gamepads };
}
