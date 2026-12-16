import { partySettings } from "./party.js";
import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { fuseSurgeGame } from "../online/game.js";
import { FuseSurgeRuntime } from "../online/runtime.js";
import type { GameRoom } from "./game-room.js";
import {
  store,
  names,
  assignment,
  social,
  endpoints,
  GAME,
} from "./page-services.js";

export function createRoomRuntime(game: GameRoom) {
  const { session } = game.access;
  const shared =
    !game.access.solo &&
    game.access.role === "host" &&
    store.getItem(names.shared) === "1";
  const runtime = new FuseSurgeRuntime(
    game.access.code,
    assignment
      ? partySettings(assignment.pick.preset, assignment.shared)
      : { ...game.lobby.settings, display: shared },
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
    fuseSurgeGame,
  );
  return { runtime };
}
