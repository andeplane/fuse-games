import { createRoomEvents } from "./room-events.js";
import { partySettings } from "./party.js";
import { PeerTransport, installRoomLifecycle } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { DEFAULT_SETTINGS } from "../engine/index.js";
import { FreightRuntime } from "../online/runtime.js";
import type { GameRoom } from "./depot-room.js";
import {
  store,
  names,
  assignment,
  social,
  endpoints,
  GAME,
} from "./page-services.js";

export function createRoomNetwork(game: GameRoom) {
  const events = createRoomEvents(game);
  const { session } = game.access;

  const shared =
    !game.access.solo &&
    game.access.role === "host" &&
    store.getItem(names.shared) === "1";
  const runtime = new FreightRuntime(
    game.access.code,
    assignment
      ? partySettings(assignment.pick.preset, assignment.shared)
      : { ...DEFAULT_SETTINGS, display: shared },
    events.callbacks,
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
      game.records.history.dispose();
      game.keys.stopPlaytestInput();
    },
    reload: () => location.reload(),
  });
  return { runtime };
}
