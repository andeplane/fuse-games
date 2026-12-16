import { partySettings } from "./party.js";
import { PeerTransport } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { botInput, blobsFor } from "../engine/index.js";
import { createFuseVolleyGame, fuseVolleyGame } from "../online/game.js";
import {
  FuseVolleyRuntime,
  type FuseVolleyCallbacks,
} from "../online/runtime.js";
import type { Page } from "./page.js";
import type { ActiveSession, RoomContext } from "./room-context.js";

export function connect(
  page: Page,
  { code, viewer }: RoomContext,
  session: ActiveSession,
  callbacks: FuseVolleyCallbacks,
) {
  const {
    assignment,
    store,
    names,
    endpoints,
    social,
    GAME,
    chosenFormat,
    chosenScoring,
    chosenBot,
  } = page;
  const { display, solo } = viewer;
  const role = session.kind === "room" ? session.role : "host";
  const shared =
    !solo && role === "host" && store.getItem(names.shared) === "1";
  return new FuseVolleyRuntime(
    code,
    assignment
      ? partySettings(
          assignment.seats.length,
          assignment.pick.preset,
          assignment.shared,
        )
      : {
          display: shared,
          scoring: chosenScoring(),
          bot: chosenBot(),
          format: chosenFormat(),
        },
    callbacks,
    session.kind === "room"
      ? {
          transport: (events) =>
            social.transport(
              code,
              session.token,
              events,
              (events) =>
                new PeerTransport(code, session.token, events, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
          displayOnly: display,
        }
      : {
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
        },
    // Solo in a team format seats three or five bots beside the player.
    solo && chosenFormat() !== "1v1"
      ? createFuseVolleyGame(botInput, blobsFor(chosenFormat()) - 1)
      : fuseVolleyGame,
  );
}
