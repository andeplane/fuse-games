import { partySettings } from "./party.js";
import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { DEFAULT_SETTINGS } from "../game/index.js";
import { FuseDriversRuntime } from "./runtime.js";
import type { GameRoom } from "./driving-room.js";
import {
  store,
  names,
  assignment,
  social,
  endpoints,
  GAME,
} from "./page-services.js";

export function createRoomNetwork(game: GameRoom) {
  const { session } = game.access;

  const shared =
    !game.access.solo &&
    game.access.role === "host" &&
    store.getItem(names.shared) === "1";
  const runtime = new FuseDriversRuntime(
    game.access.code,
    assignment
      ? partySettings(
          assignment.pick.preset,
          assignment.shared,
          assignment.round,
        )
      : { ...DEFAULT_SETTINGS, display: shared },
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
          autoStartSolo: false,
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
        },
  );
  return { runtime };
}
