import { createLeadClock, ticksAhead } from "fuse-netcode";
import { botInput, type WorldView } from "../engine/index.js";
import { VIEW_H, VIEW_W } from "../engine/view-kit.js";
import { createScene } from "../render/scene.js";
import type { MakeSurface } from "../render/surface.js";
import { drawn } from "./interpolate.js";
import {
  createSmoother,
  forward,
  forwardInputs,
  loggedBits,
  memoBot,
} from "./forward.js";
import { pixelScale } from "./presenter.js";
import { query } from "./page-services.js";
import type { RoomPage } from "./room-page.js";
import { createPlayScreen, fitPlayViewport, el } from "fuse-ui";

/** The renderer's surfaces in the browser: a canvas and its 2D context, smoothing off, `putImageData` the fast path. */
const canvasSurface: MakeSurface<HTMLCanvasElement> = (width, height) => {
  const image = el("canvas");
  [image.width, image.height] = [width, height];
  const paint = image.getContext("2d")!;
  paint.imageSmoothingEnabled = false;
  const putPixels = (rgba: Uint8ClampedArray<ArrayBuffer>) =>
    paint.putImageData(new ImageData(rgba, width, height), 0, 0);
  return { image, paint, putPixels };
};
/** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
const drawAhead = query.get("lead") !== "off",
  /** `?probe` publishes where this device's hero was last drawn, for `scripts/lead-press-latency.ts`. */
  probe = query.has("probe");
interface Display {
  screen: HTMLElement;
  canvas: HTMLCanvasElement;
  stage: HTMLElement;
  playScreen: ReturnType<typeof createPlayScreen>;
}
function createPicture(page: RoomPage) {
  const smoother = createSmoother(),
    leadClock = createLeadClock(),
    drawBot = memoBot(botInput);
  /** What to draw now: the forward run while heroes can be steered, otherwise the two newest frames blended. */
  const picture = (now: number): WorldView | null => {
    const timing = page.runtime.frameTiming(),
      state = page.runtime.roomState(),
      newer = timing?.newer,
      world = state?.world;
    if (
      !drawAhead ||
      !timing ||
      !newer?.world ||
      !state ||
      !world ||
      !(
        state.stage === "running" ||
        (state.stage === "between" && world.camp)
      ) ||
      newer.matchId !== state.matchId ||
      newer.round !== state.round ||
      newer.world.camp !== world.camp ||
      newer.world.step !== world.step
    )
      return drawn(timing);
    const revision = timing.revision ?? 0;
    return smoother.apply(
      forward(
        world,
        leadClock(ticksAhead(timing), newer.logTick, now),
        forwardInputs(
          state,
          page.runtime.self,
          page.runtime.heldNow,
          drawBot(`${state.matchId}:${state.round}:${world.camp}:${revision}`),
        ),
      ),
      `${state.matchId}:${state.round}:${world.camp}`,
      revision,
      world.step,
      loggedBits(state, world),
      now,
      state.seats.get(page.runtime.self)?.slot ?? -1,
    );
  };
  return picture;
}
function fitCanvas({
  canvas,
  screen,
  playScreen,
  pixels,
}: Omit<Display, "stage"> & { pixels: HTMLCanvasElement }) {
  let gutterX = 0,
    gutterY = 0;
  // The screen's own area (a border is not drawable), in device pixels.
  const ratio = window.devicePixelRatio || 1,
    scale = pixelScale(screen.clientWidth * ratio, screen.clientHeight * ratio);
  canvas.width = VIEW_W * scale;
  canvas.height = VIEW_H * scale;
  const mobile = playScreen.mode() !== "off";
  const width = screen.clientWidth,
    height = screen.clientHeight;
  if (mobile && width && height) {
    const phone = fitPlayViewport(width, height, VIEW_W, VIEW_H);
    gutterX = Math.ceil(phone.x / phone.scale);
    gutterY = Math.ceil(phone.y / phone.scale);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  } else gutterX = gutterY = 0;
  pixels.width = VIEW_W + 2 * gutterX;
  pixels.height = VIEW_H + 2 * gutterY;
  canvas.style.width = `${canvas.width / ratio}px`;
  canvas.style.height = `${canvas.height / ratio}px`;
  return { gutterX, gutterY };
}
function publishPosition(page: RoomPage, world: WorldView) {
  const slot = page.runtime.roomState()?.seats.get(page.runtime.self)?.slot,
    mine = world.heroes.find((hero) => hero.seat === slot);
  Reflect.set(window, "__leadProbe", {
    at: performance.now(),
    x: mine?.x,
    y: mine?.y,
  });
}
export function startPainting(
  page: RoomPage,
  { screen, canvas, stage, playScreen }: Display,
  poll: () => void,
) {
  // ---- drawing ----
  const pixels = el("canvas");
  pixels.width = VIEW_W;
  pixels.height = VIEW_H;
  const native = pixels.getContext("2d")!,
    g = canvas.getContext("2d")!,
    scene = createScene(canvasSurface);
  let gutterX = 0,
    gutterY = 0;
  const clip = () => {
    native.save();
    native.beginPath();
    native.rect(0, 0, VIEW_W, VIEW_H);
    native.clip();
  };
  const restore = () => native.restore();
  const fit = () => {
    ({ gutterX, gutterY } = fitCanvas({ canvas, screen, playScreen, pixels }));
  };
  new ResizeObserver(fit).observe(screen);
  // ---- the newest folded world played forward to the clock, once per animation frame ----
  const picture = createPicture(page);
  const paint = (now: number) => {
    // A room that has ended draws nothing more, so its loop ends with it.
    if (page.over) return;
    // A hidden page, or the phone's MENU open over the pads, reads no gamepad: it must not steer from behind them.
    poll();
    const world = stage.hidden ? null : picture(now);
    if (world) {
      if (probe) publishPosition(page, world);
      native.setTransform(1, 0, 0, 1, gutterX, gutterY);
      native.imageSmoothingEnabled = false;
      scene.draw(
        native,
        world,
        Math.floor((now * 60) / 1000),
        page.model?.hud,
        gutterX || gutterY ? { gutterX, gutterY, clip, restore } : undefined,
      );
      // Resizing the canvas resets its context, smoothing included.
      g.imageSmoothingEnabled = false;
      const { scale, x, y } = fitPlayViewport(
        canvas.width,
        canvas.height,
        VIEW_W,
        VIEW_H,
      );
      g.drawImage(
        pixels,
        x - gutterX * scale,
        y - gutterY * scale,
        pixels.width * scale,
        pixels.height * scale,
      );
    }
    requestAnimationFrame(paint);
  };
  requestAnimationFrame(paint);
}
