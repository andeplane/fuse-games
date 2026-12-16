import { track } from "./analytics.js";
import { createRoomSettingsDialog } from "./dialogs/room-settings.js";
import { PICKUP_LABELS } from "./pickup-labels.js";
import { SETTINGS_KEY } from "../engine/room-settings.js";
import type { RiderApp } from "./rider-app.js";
import { apiUrl, appUrl } from "./endpoints.js";
import { read, storage, save } from "./rider-services.js";
import { LAST_ROOM_KEY } from "./landing-route.js";
import { createMenuDialog } from "./dialogs/menu.js";
import { endRoom } from "fuse-network-fe";

const END_ROOM_TIMEOUT_MS = 2500;
export function setupMenu(riderApp: RiderApp) {
  return createMenuDialog(riderApp.lobby.dialogs, {
    solo: riderApp.page.solo,
    canEnd: () => riderApp.session.isHost,
    playerId: () => riderApp.session.id,
    standings: () => riderApp.session.snapshot?.leaderboard ?? [],
    linkDiagnostics: () => riderApp.page.app.dataset.linkDiagnostics,
    statsHidden: () => riderApp.network.statsPanel.hidden,
    toggleStats: () => {
      riderApp.network.statsPanel.hidden = !riderApp.network.statsPanel.hidden;
    },
    leave: async (ending) => {
      riderApp.network.runtime.stop();
      if (ending) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), END_ROOM_TIMEOUT_MS);
        try {
          await endRoom(apiUrl, riderApp.page.code, riderApp.page.token, {
            signal: controller.signal,
            keepalive: true,
          });
        } catch {
          /* Host heartbeat expiry also closes the room if the network is unavailable. */
        } finally {
          clearTimeout(timer);
        }
        riderApp.page.forgetHostToken();
      }
      if (read(LAST_ROOM_KEY) === riderApp.page.code)
        storage.removeItem(LAST_ROOM_KEY);
      location.href = appUrl();
    },
  });
}

export function setupRoomSettings(riderApp: RiderApp) {
  return createRoomSettingsDialog(riderApp.lobby.dialogs, {
    solo: riderApp.page.solo,
    labels: PICKUP_LABELS,
    settings: () => riderApp.session.settings,
    save: (draft) => {
      if (
        !riderApp.network.runtime.command({
          type: "settings",
          settings: draft,
        })
      )
        return false;
      riderApp.session.pendingSettings = {
        draft,
        before: JSON.stringify(riderApp.session.settings),
        at: performance.now(),
      };
      riderApp.session.settings = draft;
      save(SETTINGS_KEY, JSON.stringify(draft));
      track("Settings Changed", {
        mode: draft.mode,
        match: draft.match,
        matchLength: draft.length,
        bombChargeTicks: draft.bombChargeTicks,
        chainReaction: draft.chainReaction,
        aimBounce: draft.aimBounce,
        map: draft.map,
        powerupTypes: Object.values(draft.weights).filter(
          (weight) => weight > 0,
        ).length,
      });
      return true;
    },
  });
}
