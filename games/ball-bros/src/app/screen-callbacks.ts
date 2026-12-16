import { observeConfirmedPlay } from "fuse-ui/play-metrics";
import { playFrame } from "./play-metrics.js";
import { type Callbacks } from "fuse-netcode";
import type { RoomView, Settings } from "../online/game.js";
import type { Impact } from "../engine/view.js";
import { roomFailure } from "./session.js";
import type { ScreenOptions, ScreenState } from "./screen-options.js";
import type { Screen } from "./screen-elements.js";
import type { bindControls } from "./screen-controls.js";

function role(options: ScreenOptions, state: ScreenState) {
  if (!options.online) return "solo";
  if (options.online.display) return "display";
  return state.shared ? "controller" : "online";
}
export function createCallbacks(
  state: ScreenState,
  options: ScreenOptions,
  {
    screen,
    input,
    update,
  }: {
    screen: Screen;
    input: ReturnType<typeof bindControls>;
    update: (v: RoomView) => void;
  },
): Callbacks<RoomView, Impact, Settings> {
  const { controlsRow, say } = screen;
  const { cancel, playScreen } = input;
  const { audio } = options;
  let admitted = false;
  function ended(message: string) {
    state.playing = false;
    cancel();
    controlsRow.hidden = true;
    playScreen.update(false);
    say(message);
  }
  return {
    ready: () => {
      admitted = true;
    },
    state: (f, settings) => {
      state.activeSettings = settings;
      state.shared = settings.display;
      const confirmed = state.runtime?.confirmedFrame();
      options.history?.({
        receipts: state.runtime?.historyReceipts?.() ?? [],
        confirmedTick: confirmed?.logTick ?? -1,
      });
      if (options.observePlay)
        observeConfirmedPlay(
          options.observePlay,
          f,
          () => state.runtime?.confirmedFrame(),
          (f) => playFrame(f, state.runtime?.self ?? "", role(options, state)),
        );
      update(f);
    },
    event: (e) => {
      state.renderer?.impact(e, options.now());
      audio.play(e);
    },
    status: (text) => say(roomFailure(text)),
    ended: () => {
      // The service uses the same close code for an unavailable room and an ended session.
      if (!admitted && options.online) {
        options.roomUnavailable(options.online.code);
        return;
      }
      ended("Room ended. Leave to create another room.");
    },
    kicked: () => {
      ended("You were removed from the room.");
    },
  };
}
