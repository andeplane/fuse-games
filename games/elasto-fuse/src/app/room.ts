import { GamepadInput } from "fuse-ui/gamepad";
import { installRoomLifecycle } from "fuse-network-fe";
import { DEFAULT_SETTINGS, type Settings } from "../online/game.js";
import { ElastoFuseRuntime } from "../online/runtime.js";
import { createSfx } from "./audio.js";
import { type Model, type Viewer } from "./presenter.js";
import type { ElastoPage } from "./main.js";
import { mountRoomUI } from "./room-ui.js";
import { startFrame } from "./room-frame.js";
import { roomDisplay } from "./room-display.js";
import { roomCallbacks } from "./room-callbacks.js";
import { installRoomKeys } from "./room-keys.js";
import { beginSession, connectRoom, receiptReporter } from "./room-network.js";

export interface LiveRoom {
  page: ElastoPage;
  code: string;
  display: boolean;
  solo: boolean;
  viewer: Viewer;
  sfx: ReturnType<typeof createSfx>;
  access: {
    readonly runtime: ElastoFuseRuntime;
    readonly gamepads: GamepadInput;
    readonly captured: Set<string>;
    settings: Settings;
    over: boolean;
    shownMatch: string;
    model: Model | undefined;
    ownSeat: { name: string; slot: number } | undefined;
  };
}

export function startRoom(page: ElastoPage, solo: boolean) {
  const room = beginSession(page, solo);
  if (!room) return;
  const { code, display, viewer, sfx } = room;
  const access: LiveRoom["access"] = {
    get runtime() {
      return runtime;
    },
    get gamepads() {
      return gamepads;
    },
    get captured() {
      return captured;
    },
    settings: { ...DEFAULT_SETTINGS },
    over: false,
    shownMatch: "",
    model: undefined,
    ownSeat: undefined,
  };
  const host: LiveRoom = { page, access, code, display, solo, viewer, sfx };
  const ui = mountRoomUI(host);
  const frame = startFrame(host, ui);
  const { gamepads, scene, measureCovered } = frame;
  const render = roomDisplay(host, ui, frame);
  const reportReceipts = receiptReporter(room, access);
  const callbacks = roomCallbacks(host, ui, render, reportReceipts);
  const runtime: ElastoFuseRuntime = connectRoom(room, callbacks);
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      stopPlaytestInput();
      ui.menu.dispose();
      scene.destroy();
    },
    reload: () => location.reload(),
  });
  window.addEventListener("resize", () => {
    scene.resize();
    measureCovered();
  });

  const { stopPlaytestInput, captured } = installRoomKeys(host, ui, gamepads);
  runtime.start();
}
