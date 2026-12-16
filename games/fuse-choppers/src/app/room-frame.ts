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
import type { FlightRoom } from "./room.js";
import type { FlightUI } from "./room-ui.js";

function projectFrame(host: FlightRoom) {
  const { page, access } = host;
  const { drawAhead } = page;
  // ---- drawing: the newest folded world played forward to the clock, once per animation frame ----
  const smoother = createSmoother(),
    leadClock = createLeadClock(),
    drawBot = memoBot(botInput),
    latch = createCueLatch();
  /** What to draw now: the forward run when the newest frame is the room's newest world, otherwise the two frames blended. */
  const picture = (now: number): WorldView | undefined => {
    const timing = access.runtime.frameTiming();
    const newer = timing?.newer.world;
    if (!timing || !newer) return undefined;
    const state = access.runtime.roomState();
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
            access.runtime.self,
            access.runtime.heldNow,
            // A bot answers the world it sees, and what this device holds changes that world ahead of the fold.
            drawBot((timing.revision ?? 0) * 64 + access.runtime.heldNow),
          ),
        ),
        timing.revision ?? 0,
        newer.step,
        { ...state.held },
        now,
        access.runtime.self,
      ),
    );
  };
  return picture;
}

export function drawFlight(host: FlightRoom, ui: FlightUI) {
  const { page, access, viewer } = host;
  const { avatarUrl, probe } = page;
  const { stage, screen, canvas, playScreen } = ui;
  // ---- drawing ----
  const g = canvas.getContext("2d")!;
  const scene = createScene(g, (width, height) => {
    const surface = document.createElement("canvas");
    surface.width = width;
    surface.height = height;
    return surface;
  });
  const atlas = new Image();
  atlas.onload = () =>
    scene.setPilotAtlas(atlas, atlas.naturalWidth, atlas.naturalHeight);
  atlas.src = avatarUrl;
  let scale = 1;
  let gutterX = 0,
    gutterY = 0;
  const fit = () => {
    // The canvas's own layout size: a phone's play screen can draw it turned, which a screen box would have swapped.
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (playScreen.mode() === "off") {
      scale = canvas.width / VIEW_W;
      gutterX = gutterY = 0;
    } else {
      const fit = fitPlayViewport(canvas.width, canvas.height, VIEW_W, VIEW_H);
      scale = fit.scale;
      gutterX = fit.x / scale;
      gutterY = fit.y / scale;
    }
  };
  new ResizeObserver(fit).observe(screen);
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const picture = projectFrame(host);
  const frame = (now: number) => {
    const world = stage.hidden ? undefined : picture(now);
    if (world) {
      if (probe) {
        const mine = world.choppers.find((c) => c.id === viewer.me);
        Reflect.set(window, "__fuseChoppersProbe", {
          at: performance.now(),
          step: world.step,
          x: mine && mine.x - world.camX,
          y: mine?.y,
          state: mine?.state,
        });
      }
      g.setTransform(scale, 0, 0, scale, gutterX * scale, gutterY * scale);
      scene.draw({
        gutterX,
        gutterY,
        world,
        me: viewer.me,
        labels: access.model?.labels ?? new Map(),
        avatars: access.avatars,
        now,
        reducedMotion,
      });
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
