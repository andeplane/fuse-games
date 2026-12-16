import { GamepadInput, browserGamepads } from "fuse-ui/gamepad";
import { botInput } from "../engine/index.js";
import type { WorldView } from "../engine/view.js";
import { createCueWatch, type Cue } from "../render/cues.js";
import { lookOf, type LookId } from "../render/looks.js";
import { createPicture } from "./picture.js";
import { createSmoother } from "../render/smooth.js";
import {
  blendViews,
  createLeadClock,
  forward,
  memoBot,
  forwardInputs,
  stepsAhead,
} from "./forward.js";
import { gamepadBits } from "./gamepad.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./game-room.js";
import {
  look,
  setLook,
  setText,
  watchLook,
  localLead,
  canBuzz,
} from "./page-services.js";

function createSampler(
  game: GameRoom,
  smoother: ReturnType<typeof createSmoother>,
) {
  const leadClock = createLeadClock();
  const drawBot = memoBot(botInput);
  /** What to draw now: the forward run when the newest frame is the room's newest world, otherwise the two frames blended. */
  return (model: Model | undefined): WorldView | undefined => {
    const timing = game.network.runtime.frameTiming();
    const newer = timing?.newer.world;
    if (!timing || !newer) return undefined;
    const state = game.network.runtime.roomState();
    const local = model?.localSlot ?? -1;
    let view: WorldView;
    if (
      state?.world &&
      state.world.step === newer.step &&
      state.stage !== "lobby"
    ) {
      const ahead = leadClock(
        stepsAhead(timing, timing.newer.tick),
        timing.newer.tick,
        performance.now(),
      );
      view = forward(
        state.world,
        ahead,
        forwardInputs(
          state,
          game.access.viewer.me,
          game.network.runtime.heldNow,
          localLead,
          drawBot,
        ),
      );
    } else {
      const older = timing.older?.world;
      const span = timing.older ? timing.newer.tick - timing.older.tick : 0;
      view =
        older && span > 0
          ? blendViews(older, newer, (timing.tick - timing.older!.tick) / span)
          : newer;
    }
    return smoother.apply(view, timing.revision ?? 0, performance.now(), local);
  };
}

function playCues(game: GameRoom, cues: readonly Cue[], local: number) {
  for (const cue of cues) {
    // The TV makes the room's sound; a phone held as a pad only buzzes when its own rider is struck.
    if (!game.stage.stage.hidden) game.access.sfx.play(cue, local);
    if (cue.kind === "hit" && cue.slot === local && canBuzz())
      navigator.vibrate?.(cue.out ? [30, 40, 60] : 25);
  }
}

export function createMatchFrames(game: GameRoom) {
  // ---- drawing: the newest folded world played forward to the clock, once per animation frame ----
  const scene = createPicture(game.stage.canvas, {
    look,
    fullStage: () => game.stage.playScreen.mode() !== "off",
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    // A device that cannot draw 3D right now shows the 2D look and the menus say so, but the look it chose stays
    // saved: a chunk that failed to load once must not turn 3D off for good.
    onFallback: (id) => setLook(id, false),
  });
  const followLook = (id: LookId) => {
    scene.setLook(id);
    setText(game.page.lookButton, `LOOK: ${lookOf(id).title}`);
  };
  const releaseLook = watchLook(followLook);
  const smoother = createSmoother();
  const gamepads = new GamepadInput(
    browserGamepads(navigator),
    gamepadBits,
    (bits) => game.page.controls.hold("gamepad", bits),
  );
  let model: Model | undefined;
  const picture = createSampler(game, smoother);
  /** A phone controller draws nothing, but still feels its rider struck: the same cues, read off the same views. */
  const feel: (view: WorldView) => readonly Cue[] = createCueWatch();
  const frame = (now: number) => {
    // Asked first, so one bad frame cannot stop the drawing for good.
    requestAnimationFrame(frame);
    gamepads.poll(
      !game.page.menu.isOpen() && !document.hidden && !game.layout.over,
    );
    const view =
      game.stage.stage.hidden && game.stage.controller.hidden
        ? undefined
        : picture(model);
    if (!view) return;
    const local = model?.localSlot ?? -1;
    const cues = game.stage.stage.hidden
      ? feel(view)
      : scene.draw(view, now, local, model?.names);
    playCues(game, cues, local);
  };
  requestAnimationFrame(frame);
  return {
    scene,
    get model() {
      return model;
    },
    set model(value: typeof model) {
      model = value;
    },
    releaseLook,
    gamepads,
  };
}
