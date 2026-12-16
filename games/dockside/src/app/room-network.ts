import { PeerTransport, installRoomLifecycle } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import {
  DEFAULT_SETTINGS,
  type Settings as DocksideSettings,
} from "../game/index.js";
import { DocksideRuntime } from "./runtime.js";
import type { GameRoom } from "./dockside-room.js";
import { store, names, social, endpoints, GAME } from "./page-services.js";

export function createRoomNetwork(game: GameRoom) {
  const { session } = game.access;

  const shared =
    !game.access.solo &&
    game.access.role === "host" &&
    store.getItem(names.shared) === "1";
  /** The room's settings as the last frame had them: the Shared TV tick changes one of them and keeps the rest. */
  let roomSettings: DocksideSettings = { ...DEFAULT_SETTINGS, display: shared };
  const runtime = new DocksideRuntime(
    game.access.code,
    roomSettings,
    game.events.callbacks,
    session.kind === "room"
      ? {
          transport: (events) =>
            social.transport(
              game.access.code,
              session.token,
              events,
              (events) =>
                new PeerTransport(game.access.code, session.token, events, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
          displayOnly: game.access.display,
        }
      : {
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
        },
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      game.table.playScreen.destroy();
      game.table.controls.dispose();
      game.table.arena?.dispose();
      game.menu.element.dispose();
    },
    reload: () => location.reload(),
  });

  return {
    runtime,
    get roomSettings() {
      return roomSettings;
    },
    set roomSettings(value: typeof roomSettings) {
      roomSettings = value;
    },
  };
}
