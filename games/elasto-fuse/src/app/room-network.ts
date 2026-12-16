import { partySettings } from "./party.js";
import { PeerTransport, validRoomCode } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { showInvalidRoomPage } from "fuse-ui";
import { DEFAULT_SETTINGS } from "../online/game.js";
import {
  ElastoFuseRuntime,
  type ElastoFuseCallbacks,
} from "../online/runtime.js";
import { createSfx } from "./audio.js";
import { type Viewer } from "./presenter.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import { sessionFor } from "./session.js";
import type { ElastoPage } from "./main.js";
import type { LiveRoom } from "./room.js";

export function beginSession(page: ElastoPage, solo: boolean) {
  const { GAME, endpoints, store, app, audio, secret, withFlags, header } =
    page;
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    showInvalidRoomPage(app, header(), withFlags(endpoints.appUrl()));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("ef-display", display);
  const viewer: Viewer = { me: "", host: solo, solo, display };
  const sfx = createSfx(audio);

  return { code, role, display, viewer, sfx, session, page, solo };
}
type RoomSession = NonNullable<ReturnType<typeof beginSession>>;

export function connectRoom(room: RoomSession, callbacks: ElastoFuseCallbacks) {
  const { page, solo, code, display, role, session } = room;
  const {
    GAME,
    assignment,
    endpoints,
    social,
    store,
    names,
    soloLevel,
    roomLevel,
  } = page;
  const shared =
    !solo && role === "host" && store.getItem(names.shared) === "1";
  return new ElastoFuseRuntime(
    code,
    assignment
      ? partySettings(
          assignment.pick.preset,
          assignment.shared,
          assignment.round,
        )
      : {
          ...DEFAULT_SETTINGS,
          display: shared,
          level: solo ? soloLevel() : roomLevel(),
          count: solo ? 1 : 3,
          order:
            solo && page.query.get("random") === "1" ? "random" : "consecutive",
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
  );
}
export function receiptReporter(room: RoomSession, access: LiveRoom["access"]) {
  const { page, code, display, session } = room;
  const { GAME, endpoints, social } = page;
  // ---- the runtime ----
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display,
    scope:
      session.kind === "room"
        ? { kind: "room", code, token: session.token }
        : { kind: "solo", signedIn: () => social.isSignedIn() },
    apiUrl: endpoints.apiUrl,
    fetch: social.reportFetch,
    playerId: () => access.runtime.self,
    confirmedTick: () => access.runtime.confirmedTick(),
  });

  return reportReceipts;
}
