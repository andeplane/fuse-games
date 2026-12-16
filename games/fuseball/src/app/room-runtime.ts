import { partySettings } from "./party.js";
import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { RANDOM } from "../engine/index.js";
import { FuseballRuntime } from "../online/runtime.js";
import type { GameRoom } from "./game-room.js";
import {
  store,
  names,
  assignment,
  chosenMap,
  chosenSeed,
  chosenSize,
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
  const runtime = new FuseballRuntime(
    game.access.code,
    assignment
      ? partySettings(
          assignment.seats.length,
          assignment.pick.preset,
          assignment.shared,
        )
      : {
          display: shared,
          mapId: chosenMap(),
          seed: chosenMap() === RANDOM ? chosenSeed() : 0,
          size: chosenSize(),
        },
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
  return { runtime };
}
