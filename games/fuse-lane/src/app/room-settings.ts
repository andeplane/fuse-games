import { DEFAULT_SETTINGS, type FuseLaneSettings } from "../game/index.js";
import { type Viewer } from "./presenter.js";
import { createPendingSettings } from "fuse-ui";
import type { GameRoom } from "./online-session.js";
import { store, names } from "./page-services.js";

export function createRoomSettings(game: GameRoom) {
  // Shared TV is ticked in the room. What the room last had is remembered for its host, so a reload alone keeps it.
  let shared =
    game.access.role === "host" &&
    store.getItem(names.tvRoom(game.access.code)) === "1";
  const viewer: Viewer = {
    me: "",
    host: false,
    solo: false,
    display: game.access.display,
    shared: false,
  };
  let settings: FuseLaneSettings = { ...DEFAULT_SETTINGS, display: shared };
  // A settings command carries every setting: a choice the room has not answered yet rides along with the next one.
  const pending = createPendingSettings<FuseLaneSettings>(() =>
    performance.now(),
  );
  const change = (patch: Partial<FuseLaneSettings>): boolean => {
    const sent = game.network.runtime.command({
      type: "settings",
      settings: pending.with(settings, patch),
    });
    if (sent) pending.sent(patch);
    return sent;
  };
  function applySettings(roomSettings: FuseLaneSettings): void {
    settings = roomSettings;
    pending.answered(roomSettings);
    viewer.shared = roomSettings.display;
    // The room's creator remembers what the room has, not what it asked for: a tick the room never took, or one
    // changed while this device was away, does not come back with a reload.
    if (
      game.access.role === "host" &&
      viewer.host &&
      roomSettings.display !== shared
    ) {
      shared = roomSettings.display;
      if (shared) store.setItem(names.tvRoom(game.access.code), "1");
      else store.removeItem(names.tvRoom(game.access.code));
    }
  }
  return {
    change,
    viewer,
    get current() {
      return settings;
    },
    applySettings,
  };
}
