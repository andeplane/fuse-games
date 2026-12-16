import { createResultsHistory } from "fuse-ui/results-history";
import { historyReceipts } from "../online/history.js";
import { installRoomLifecycle } from "fuse-network-fe";
import { DEFAULT_SETTINGS, type Settings } from "../engine/index.js";
import { ChopperRuntime } from "../online/runtime.js";
import { createSfx } from "./audio.js";
import { type Model, type Viewer } from "./presenter.js";
import { mountRoom } from "./room-ui.js";
import { drawFlight } from "./room-frame.js";
import { flightCues } from "./room-cues.js";
import { roomDisplay } from "./room-display.js";
import { installKeys } from "./room-keys.js";
import type { FlightPage } from "./page.js";
import { connectFlight, beginSession } from "./room-session.js";
import { roomCallbacks } from "./room-callbacks.js";

export interface FlightRoom {
  page: FlightPage;
  code: string;
  solo: boolean;
  display: boolean;
  viewer: Viewer;
  history: ReturnType<typeof createResultsHistory>;
  leaveRoom: () => void;
  sfx: ReturnType<typeof createSfx>;
  access: {
    readonly runtime: ChopperRuntime;
    readonly captured: Set<string>;
    over: boolean;
    model: Model | undefined;
    ownSeat: { name: string; slot: number } | undefined;
    avatars: Map<string, string>;
    settings: Settings;
  };
}
export function launch(page: FlightPage, solo: boolean) {
  const room = beginSession(page, solo);
  if (!room) return;
  const { viewer, history, code, display } = room;
  const { party, endpoints, withFlags } = page;
  const leaveRoom = () => {
    if (party) return;
    controls.clear();
    history.close(
      () => {
        const state = runtime.roomState();
        return {
          receipts: state ? historyReceipts(state) : [],
          confirmedTick: runtime.confirmedFrame()?.logTick ?? -1,
        };
      },
      () => {
        runtime.stop();
        location.href = withFlags(endpoints.appUrl());
      },
    );
  };

  const sfx = page.startAudio();
  const access: FlightRoom["access"] = {
    get runtime() {
      return runtime;
    },
    get captured() {
      return captured;
    },
    settings: { ...DEFAULT_SETTINGS },
    over: false,
    model: undefined,
    ownSeat: undefined,
    avatars: new Map(),
  };
  const host = {
    viewer,
    history,
    code,
    display,
    page,
    solo,
    leaveRoom,
    sfx,
    access,
  };
  const ui = mountRoom(host);
  const { controls } = ui;
  drawFlight(host, ui);
  const render = roomDisplay(host, ui);
  const listen = flightCues(host);
  const callbacks = roomCallbacks(host, ui, render, listen);
  const runtime = connectFlight(room, callbacks);
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      history.dispose();
      stopPlaytestInput();
    },
    reload: () => location.reload(),
  });

  const { captured, stopPlaytestInput } = installKeys(host, ui);
  runtime.start();
}
