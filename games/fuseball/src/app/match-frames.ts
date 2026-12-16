import { createLeadClock, ticksAhead } from "fuse-netcode";
import { botInput, type WorldView } from "../engine/index.js";
import { blend, fraction } from "../render/interpolate.js";
import {
  createCueLatch,
  createSmoother,
  forward,
  forwardInputs,
  memoBot,
} from "./forward.js";
import { createScene } from "../render/scene.js";
import { type Model } from "./presenter.js";
import type { GameRoom } from "./game-room.js";
import { drawAhead, probe } from "./page-services.js";

export function createMatchFrames(game: GameRoom) {
  // ---- drawing: the newest folded world played forward to the clock, once per animation frame ----
  const scene = createScene(game.stage.canvas, {
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    fullStage: () => game.stage.playScreen.mode() !== "off",
  });
  let model: Model | undefined;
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
    return smoother.apply(
      forward(
        state.world,
        ahead,
        forwardInputs(
          state,
          game.network.runtime.self,
          game.network.runtime.heldNow,
          drawBot(timing.revision ?? 0),
        ),
      ),
      timing.revision ?? 0,
      newer.step,
      state.world.riders.map((rider) => state.held[rider.id] ?? 0),
      now,
      model?.localIndex ?? -1,
    );
  };
  const frame = (now: number) => {
    const drawn = game.stage.stage.hidden ? undefined : picture(now),
      world =
        drawn &&
        latch(drawn, game.network.runtime.frameTiming()?.newer.matchId ?? "");
    if (world) {
      if (probe) {
        const mine = world.riders[model?.localIndex ?? -1];
        Reflect.set(window, "__fuseballProbe", {
          at: performance.now(),
          step: world.step,
          x: mine?.x,
          y: mine?.y,
        });
      }
      for (const cue of scene.draw(
        world,
        now,
        model?.localSlot ?? -1,
        model?.names,
        model?.localIndex ?? -1,
      ))
        game.access.sfx.play(cue);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return {
    get model() {
      return model;
    },
    set model(value: typeof model) {
      model = value;
    },
    scene,
  };
}
