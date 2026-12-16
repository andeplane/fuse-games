import { createLeadClock, ticksAhead } from "fuse-netcode";
import { botInput } from "../engine/world.js";
import type { WorldView } from "../engine/view.js";
import { createSmoother, forward, forwardInputs, memoBot } from "./forward.js";
import {
  CEMETERY_HEIGHT,
  CEMETERY_WIDTH,
  cemeteryFrame,
  draw,
} from "../render/scene.js";
import type { Controls } from "./controls.js";
import type { Page } from "./page.js";

function createPicture({ drawAhead, liveRoom }: Page) {
  // ---- drawing: the newest folded night played forward to the clock, once per animation frame ----
  const smoother = createSmoother(),
    leadClock = createLeadClock(),
    drawBot = memoBot(botInput);
  /** What to draw now: the forward run while the night runs, otherwise the newest folded world as it is. */
  const picture = (now: number): WorldView | null | undefined => {
    const timing = liveRoom.runtime?.frameTiming(),
      state = liveRoom.runtime?.roomState(),
      newer = timing?.newer.world;
    if (
      !drawAhead ||
      !liveRoom.runtime ||
      !timing ||
      !newer ||
      state?.stage !== "running" ||
      state.world?.tick !== newer.tick
    )
      return liveRoom.latest?.world;
    const revision = timing.revision ?? 0;
    return smoother.apply(
      forward(
        state.world,
        leadClock(ticksAhead(timing), timing.newer.logTick, now),
        forwardInputs(
          state,
          liveRoom.self,
          liveRoom.runtime.heldNow,
          drawBot(`${state.matchId}:${state.round}:${revision}`),
        ),
      ),
      `${state.matchId}:${state.round}`,
      revision,
      newer.tick,
      state.held,
      now,
      liveRoom.self,
    );
  };
  return picture;
}

function paintWorld(
  { liveRoom }: Page,
  world: WorldView,
  c: HTMLCanvasElement,
  playScreen: Controls["playScreen"],
) {
  const full = playScreen.mode() !== "off";
  const width = full ? c.clientWidth : CEMETERY_WIDTH;
  const height = full ? c.clientHeight : CEMETERY_HEIGHT;
  if (width > 0 && height > 0) {
    if (c.width !== width) c.width = width;
    if (c.height !== height) c.height = height;
    const ctx = c.getContext("2d")!;
    if (full) {
      const frame = cemeteryFrame(width, height);
      ctx.setTransform(frame.scale, 0, 0, frame.scale, frame.x, frame.y);
      draw(ctx, world, liveRoom.self, frame);
    } else draw(ctx, world, liveRoom.self);
  }
}

export function startDrawing(
  page: Page,
  c: HTMLCanvasElement,
  playScreen: Controls["playScreen"],
) {
  const { probe, audio, liveRoom } = page;
  const picture = createPicture(page);
  const render = (now: number) => {
    if (!liveRoom.alive) return;
    const world = c.hidden ? undefined : picture(now);
    if (world) {
      if (probe) {
        const mine = world.hunters.find((h) => h.id === liveRoom.self);
        Reflect.set(window, "__leadProbe", {
          at: performance.now(),
          x: mine?.x,
          y: mine?.y,
        });
      }
      paintWorld(page, world, c, playScreen);
    }
    audio.frame();
    requestAnimationFrame(render);
  };
  requestAnimationFrame(render);
}
