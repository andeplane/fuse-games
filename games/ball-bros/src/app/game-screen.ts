import { view } from "../engine/view.js";
import { createArena } from "../engine/state.js";
import type { ScreenOptions, ScreenState } from "./screen-options.js";
import { createScreen } from "./screen-elements.js";
import { bindControls } from "./screen-controls.js";
import { createHud } from "./screen-hud.js";
import { createCallbacks } from "./screen-callbacks.js";
import { createPainter } from "./screen-painter.js";

export type { Client, ScreenOptions } from "./screen-options.js";
function preview() {
  return view(
    0,
    "preview",
    createArena(
      ["You", "Sparks", "Ricochet", "Comet", "Pixel"].map((name, slot) => ({
        id: slot === 0 ? "solo" : `bot-${slot}`,
        name,
        slot,
        bot: slot !== 0,
      })),
    ),
  );
}
export function mountGame(root: HTMLElement, options: ScreenOptions) {
  const abort = new AbortController(),
    signal = abort.signal;
  const state: ScreenState = {
    graphicsFailed: false,
    retrying: false,
    playing: false,
    shared: options.online?.shared ?? false,
    activeSettings: options.settings,
    stopped: false,
  };
  const screen = createScreen(root, options, state, {
    cancel: () => cancel(),
    begin,
  });
  const {
    toast,
    start,
    restart,
    canvasHost,
    say,
    panel,
    overlay,
    layout,
    status,
    menu,
    showResult,
  } = screen;
  const input = bindControls(root, options, state, { screen, signal });
  const { cancel, playScreen, stopPlaytestInput } = input;
  const hud = createHud(root, options, state, { screen, input });
  const { update } = hud;
  const { audio } = options;
  function startFailure(error: unknown) {
    if (state.stopped) return;
    state.graphicsFailed = true;
    state.playing = false;
    playScreen.update(false);
    // During handoff the child frame is inert. Only the Cup can offer a retry.
    if (options.party)
      return options.party.error("Ball Bros could not start its arena.");
    // The retry is on the overlay, under the results screen.
    showResult(undefined);
    overlay.hidden = false;
    layout.hidden = false;
    state.retrying = true;
    if (panel) panel.element.hidden = true;
    status.hidden = false;
    start.hidden = false;
    say(
      `Could not start: ${error instanceof Error ? error.message : String(error)}`,
    );
    start.textContent = "RETRY ARENA";
  }
  function activate() {
    if (state.stopped) return;
    say("Ready for first contact");
    cancel();
    hud.reset();
    audio.unlock();
    overlay.hidden = true;
    start.blur();
    state.playing = !options.online;
    restart.hidden = !!options.online;
    root.classList.add("in-match");
    restart.blur();
    if (state.runtime && state.latest?.arena?.phase === "over") {
      state.runtime.command({ type: "action", action: "rematch" });
      return;
    }
    state.runtime?.stop();
    state.runtime = options.runtime(
      createCallbacks(state, options, { screen, input, update }),
    );
    state.runtime.start();
  }
  async function begin(): Promise<void> {
    if (options.online && state.runtime && !state.graphicsFailed) {
      state.runtime.command({ type: "action", action: "rematch" });
      return;
    }
    start.disabled = true;
    state.retrying = false;
    try {
      if (!state.renderer || state.graphicsFailed) {
        state.renderer?.destroy();
        state.renderer = options.renderer(canvasHost);
        state.graphicsFailed = false;
      }
      await state.renderer.ready;
      activate();
    } catch (error) {
      startFailure(error);
    } finally {
      start.disabled = false;
    }
  }
  start.addEventListener("click", () => void begin(), { signal });
  restart.addEventListener("click", () => void begin(), { signal });
  update(preview());
  toast.textContent = "";
  function showArenaPaintFailure(): void {
    state.graphicsFailed = true;
    cancel();
    state.runtime?.stop();
    state.runtime = undefined;
    state.playing = false;
    playScreen.update(false);
    if (options.party)
      return options.party.error("The Ball Bros arena stopped rendering.");
    showResult(undefined);
    overlay.hidden = false;
    layout.hidden = false;
    state.retrying = true;
    if (panel) panel.element.hidden = true;
    start.hidden = false;
    start.textContent = "RETRY ARENA";
    status.hidden = false;
    say("Arena rendering stopped. Retry to start a fresh round.");
  }

  const stopPainting = createPainter(
    root,
    options,
    state,
    showArenaPaintFailure,
  );
  void begin();
  return () => {
    state.stopped = true;
    stopPlaytestInput();
    cancel();
    state.runtime?.stop();
    playScreen.destroy();
    stopPainting();
    state.renderer?.destroy();
    audio.destroy();
    abort.abort();
    menu.dispose();
  };
}
