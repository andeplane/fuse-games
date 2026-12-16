import { GamepadInput, browserGamepads } from "fuse-ui/gamepad";
import { stageBox } from "fuse-ui";
import { GAS, RESTART } from "../engine/input.js";
import type { WorldView } from "../engine/view.js";
import { cueGate, cuesBetween, type Cue } from "../render/cues.js";
import { createScene } from "../render/scene.js";
import { createSmoother } from "../render/smooth.js";
import { browserCanvas, browserImages, browserTint, loadArt } from "./art.js";
import { createGhosts, project } from "./forward.js";
import { gamepadBits } from "./gamepad.js";
import type { LiveRoom } from "./room.js";
import type { RoomUI } from "./room-ui.js";

function connectPads(host: LiveRoom, ui: RoomUI) {
  const { access } = host;
  const { page } = host;
  const { party } = page;
  const { controls, rematch, mainAction } = ui;
  let padBits = 0;
  return new GamepadInput(browserGamepads(navigator), gamepadBits, (bits) => {
    // On a result, a pad's gas pressed afresh is the main button, as Enter is on the keys, and its restart a retry.
    const fresh = bits & ~padBits & (GAS | RESTART);
    padBits = bits;
    if (!party && fresh && !access.model?.riding && access.model?.result?.host)
      if (fresh & RESTART) rematch();
      else mainAction();
    controls.hold("gamepad", bits);
  });
}
function createProbe(query: URLSearchParams) {
  /** `?probe`: the last frames drawn, for a smoke test to read how evenly each bike moved. Off otherwise. */
  return query.has("probe")
    ? (now: number, own: number | undefined, view: WorldView) => {
        const frames = ((
          window as { __elastoFrames?: unknown[] }
        ).__elastoFrames ??= []);
        frames.push({
          now,
          own,
          phase: view.phase,
          riders: view.riders.map((rider) => ({
            x: rider.bike.x,
            y: rider.bike.y,
            step: rider.step,
            status: rider.status,
          })),
        });
        if (frames.length > 2000) frames.shift();
      }
    : undefined;
}
function projectRace(
  host: LiveRoom,
  smoother: ReturnType<typeof createSmoother>,
) {
  const { viewer, access } = host;
  const { page } = host;
  const ghosts = createGhosts();
  const probe = createProbe(page.query);
  /**
   * What to draw now: every bike played on from the room's newest world to its own clock. This device's bike runs
   * on this device's clock alone; the others are ghosts, eased.
   */
  const picture = (): WorldView | undefined => {
    const state = access.runtime.roomState();
    const world = state?.world;
    if (!state || !world || state.stage === "lobby") return undefined;
    const now = performance.now();
    const plans = ghosts(state, viewer.me, now);
    const ride = access.runtime.localRide();
    if (ride) plans[ride.slot] = { to: ride.step, bits: ride.bits };
    let view = project(world, plans);
    if (ride && view.phase !== "over") {
      // The start and the clock are this device's too: its bike goes on its own count.
      const step = Math.max(0, Math.floor(ride.step));
      view =
        ride.step < 0
          ? { ...view, phase: "countdown", go: Math.ceil(-ride.step), step: 0 }
          : {
              ...view,
              phase: "racing",
              go: 0,
              step,
              left: Math.max(0, world.close - step),
            };
    }
    const shown = smoother.apply(
      view,
      access.runtime.frameTiming()?.revision ?? 0,
      now,
      access.model?.localSlot ?? -1,
    );
    probe?.(now, ride?.step, shown);
    return shown;
  };

  return picture;
}
function playRiderCues(
  sfx: LiveRoom["sfx"],
  cues: readonly Cue[],
  local: number,
) {
  for (const cue of cues) {
    // A rider hears its own apples and crashes; a shared screen and a watcher hear everyone's.
    const mine = !("slot" in cue) || local === -1 || cue.slot === local;
    if (!mine) continue;
    sfx.play(cue);
    if (cue.kind === "crash" && local !== -1) navigator.vibrate?.(40);
    if (cue.kind === "apple" && local !== -1) navigator.vibrate?.(10);
  }
}

export function startFrame(host: LiveRoom, ui: RoomUI) {
  const { sfx, access } = host;
  const { menu, modalOpen, touch, controller, stage, screen, canvas } = ui;
  // ---- drawing: the newest folded world played forward to the clock, once per animation frame ----
  const scene = createScene(canvas, {
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    art: loadArt(import.meta.env.BASE_URL, browserImages, browserTint),
    createCanvas: browserCanvas,
  });
  const smoother = createSmoother();

  const gamepads = connectPads(host, ui);
  const picture = projectRace(host, smoother);
  /** What of the canvas the touch buttons float over (a phone on its side), in CSS pixels; nothing when they sit below it. */
  let covered: { left: number; right: number; bottom: number } | undefined;
  const measureCovered = () => {
    covered = undefined;
    const [left, right] = [...touch.row.children];
    if (touch.row.hidden || stage.hidden || !left || !right) return;
    // In the stage's own frame: an upright phone draws the race turned.
    const pads = stageBox(touch.row),
      picture = stageBox(screen);
    const bottom =
      Math.min(picture.bottom, pads.bottom) - Math.max(picture.top, pads.top);
    if (bottom <= 0) return;
    covered = {
      left: Math.max(0, stageBox(left).right - picture.left),
      right: Math.max(0, picture.right - stageBox(right).left),
      bottom,
    };
  };
  /** A phone controller draws nothing, but still hears and feels its own bike: the cues read off its own views. */
  let felt: WorldView | undefined;
  const heard = cueGate();
  const frame = (now: number) => {
    // Asked first, so one bad frame cannot stop the drawing for good.
    if (!access.over) requestAnimationFrame(frame);
    gamepads.poll(
      !menu.isOpen() && !modalOpen() && !document.hidden && !access.over,
    );
    const view = stage.hidden && controller.hidden ? undefined : picture();
    if (!view || !access.model) {
      sfx.engine(0, false, false);
      return;
    }
    const local = access.model.localSlot;
    let cues: readonly Cue[];
    if (stage.hidden) {
      cues = heard(cuesBetween(felt, view), now);
      felt = view;
      sfx.engine(0, false, false);
    } else {
      const drawn = scene.draw(view, now, {
        follow: access.model.follow,
        local,
        names: access.model.tags,
        title: access.model.title,
        ...(covered ? { covered } : {}),
      });
      cues = drawn.cues;
      sfx.engine(
        drawn.rev,
        drawn.gas,
        local !== -1 &&
          view.phase === "racing" &&
          !menu.isOpen() &&
          !modalOpen(),
      );
    }
    playRiderCues(sfx, cues, local);
  };
  requestAnimationFrame(frame);

  return { scene, measureCovered, gamepads };
}
export type RoomFrame = ReturnType<typeof startFrame>;
