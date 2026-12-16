import { fitPlayViewport } from "fuse-ui";
import { createLeadClock, ticksAhead } from "fuse-netcode";
import { botInput } from "../engine/index.js";
import { blend, fraction } from "../render/interpolate.js";
import type { WorldView } from "../engine/index.js";
import {
  createCueLatch,
  createSmoother,
  forward,
  forwardInputs,
  memoBot,
} from "./forward.js";
import { createScene, VIEW_H, VIEW_W } from "../render/scene.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./depot-room.js";
import { make, drawAhead, probe, reducedMotion } from "./page-services.js";
import { animations } from "./animation.js";

export function createTrainCamera(game: GameRoom) {
  // ---- drawing ----
  const g = game.arena.canvas.getContext("2d")!;
  const scene = createScene(g, make);
  let scale = 1;
  let gutterX = 0,
    gutterY = 0;
  const fit = () => {
    // The canvas's own layout size: a phone's play screen can draw it turned, which a screen box would have swapped.
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    game.arena.canvas.width = Math.max(
      1,
      Math.round(game.arena.canvas.clientWidth * ratio),
    );
    game.arena.canvas.height = Math.max(
      1,
      Math.round(game.arena.canvas.clientHeight * ratio),
    );
    if (game.input.playScreen.mode() === "off") {
      scale = game.arena.canvas.width / VIEW_W;
      gutterX = gutterY = 0;
    } else {
      const fit = fitPlayViewport(
        game.arena.canvas.width,
        game.arena.canvas.height,
        VIEW_W,
        VIEW_H,
      );
      scale = fit.scale;
      gutterX = fit.x / scale;
      gutterY = fit.y / scale;
    }
  };
  new ResizeObserver(fit).observe(game.arena.screen);
  let model: Model | undefined;
  // ---- drawing: the newest folded world played forward to the clock, once per animation frame ----
  const smoother = createSmoother(),
    leadClock = createLeadClock(),
    drawBot = memoBot(botInput),
    latch = createCueLatch();
  /** What to draw now: the forward run when the newest frame is the room's newest world, otherwise the two frames blended. */
  const picture = (now: number): WorldView | undefined => {
    const timing = game.network.runtime.frameTiming();
    const newer = timing?.newer.world;
    if (!timing || !newer) return undefined;
    const state = game.network.runtime.roomState();
    if (
      !drawAhead ||
      state?.stage !== "running" ||
      !state.world ||
      state.world.step !== newer.step
    )
      return blend(
        timing.older?.world,
        newer,
        fraction(timing.older?.tick, timing.newer.tick, timing.tick),
      );
    const ahead = leadClock(ticksAhead(timing), timing.newer.logTick, now);
    return latch(
      smoother.apply(
        forward(
          state.world,
          ahead,
          forwardInputs(
            state,
            game.network.runtime.self,
            game.network.runtime.heldNow,
            // A bot answers the world it sees, and what this device holds changes that world ahead of the fold.
            drawBot((timing.revision ?? 0) * 64 + game.network.runtime.heldNow),
          ),
        ),
        timing.revision ?? 0,
        newer.step,
        { ...state.held },
        now,
        game.network.runtime.self,
      ),
    );
  };
  animations.add((now) => {
    const world = game.arena.stage.hidden ? undefined : picture(now);
    if (!world) return;
    if (probe) {
      const mine = world.trains.find((t) => t.id === game.access.viewer.me);
      Reflect.set(window, "__fuseFreightProbe", {
        at: performance.now(),
        step: world.step,
        hx: mine?.hx,
        hy: mine?.hy,
      });
    }
    g.setTransform(scale, 0, 0, scale, gutterX * scale, gutterY * scale);
    scene.draw({
      gutterX,
      gutterY,
      world,
      me: game.access.viewer.me,
      labels: model?.labels ?? new Map(),
      now,
      reducedMotion,
    });
  });
  return {
    get model() {
      return model;
    },
    set model(value: typeof model) {
      model = value;
    },
  };
}
