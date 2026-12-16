import * as net from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { DEFAULT_SETTINGS } from "../online/game.js";
import { BombersRuntime, type BombersCallbacks } from "../online/runtime.js";
import type { Session, Store } from "./session.js";
import { partySettings } from "./party.js";
import {
  GAME,
  assignment,
  social,
  names,
  endpoints,
} from "./room-environment.js";

interface Connection {
  store: Store;
  session: Extract<Session, { kind: "room" | "solo" }>;
  code: string;
  callbacks: BombersCallbacks;
  display: boolean;
}
export function connectRoom({
  store,
  session,
  code,
  callbacks,
  display,
}: Connection) {
  const solo = session.kind === "solo";
  // What the creator chose on the landing page for this room; a joiner's settings are the room's anyway.
  const shared =
    !solo &&
    session.role === "host" &&
    store.getItem(names.sharedRoom(code)) === "1";
  return new BombersRuntime(
    code,
    assignment
      ? partySettings(assignment.shared)
      : { ...DEFAULT_SETTINGS, display: shared },
    callbacks,
    session.kind === "solo"
      ? { humanName: social.playerName(store.getItem(names.name)) ?? undefined }
      : {
          cup: !!assignment,
          transport: (events) =>
            social.transport(
              code,
              session.token,
              events,
              (events) =>
                new net.PeerTransport(code, session.token, events, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
          displayOnly: display,
        },
  );
}
