import { createLeadClock, ticksAhead, type FrameTiming } from "fuse-netcode";
import { createSmoother, forward, forwardInputs } from "./forward.js";
import type { RoomView } from "../online/game.js";
import { interpolate } from "../render/present.js";
import type { BallView } from "../engine/view.js";
import type { ScreenOptions, ScreenState } from "./screen-options.js";

export function createPainter(
  root: HTMLElement,
  options: ScreenOptions,
  state: ScreenState,
  onError: () => void,
) {
  const document = root.ownerDocument;
  const query = new URLSearchParams(options.search ?? "");
  /** `?lead=off` draws the old way, a tick behind the clock and blended, to compare the feel against. */
  const drawAhead = query.get("lead") !== "off",
    /** For latency measurements: `?probe` publishes where this device's paddle was last drawn. */
    probe = query.has("probe"),
    smoother = createSmoother(),
    leadClock = createLeadClock();
  /**
   * What to draw now: the room's newest arena played forward to the clock when the newest frame is that arena,
   * otherwise the two newest frames blended a tick behind it.
   */
  function picture(timing: FrameTiming<RoomView>, now: number): BallView {
    const lead = drawAhead ? state.runtime?.lead?.() : undefined;
    if (!lead || lead.tick !== timing.newer.tick)
      return interpolate(timing.older, timing.newer, timing.tick);
    const ahead = leadClock(ticksAhead(timing), timing.newer.logTick, now),
      me = state.runtime?.self ?? "";
    return {
      ...timing.newer,
      arena: smoother.apply(
        forward(
          lead.arena,
          ahead,
          forwardInputs(lead.connected, me, lead.control),
        ),
        timing.revision ?? 0,
        lead.arena,
        lead.matchId,
        now,
        me,
      ),
    };
  }
  function publish(drawn: BallView) {
    const mine = drawn.arena?.bases.find(
      (base) => base.id === state.runtime?.self,
    );
    Reflect.set(root.ownerDocument.defaultView ?? {}, "__ballBrosProbe", {
      at: options.now(),
      angle: mine?.angle,
      radius: mine?.radius,
    });
  }
  let frame = 0;
  function draw(
    timing: ReturnType<NonNullable<ScreenState["runtime"]>["frameTiming"]>,
    now: number,
  ) {
    if (
      state.graphicsFailed ||
      document.hidden ||
      root.classList.contains("controller-mode")
    )
      return;
    const drawn = timing ? picture(timing, now) : state.latest;
    if (!drawn) return;
    if (timing && probe) publish(drawn);
    state.renderer?.paint(drawn, now);
  }
  function paint(now: number): void {
    const timing = state.runtime?.frameTiming();
    try {
      draw(timing, now);
    } catch {
      onError();
    }
    frame = options.frame(paint);
  }
  frame = options.frame(paint);
  return () => options.cancelFrame(frame);
}
