import { createResultsHistory } from "fuse-ui/results-history";
import { partySettings } from "./party.js";
import { PeerTransport, validRoomCode } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { showInvalidRoomPage } from "fuse-ui";
import { ChopperRuntime, type ChopperCallbacks } from "../online/runtime.js";
import { type Viewer } from "./presenter.js";
import { sessionFor } from "fuse-ui/room-session";
import type { FlightPage } from "./page.js";

export function beginSession(page: FlightPage, solo: boolean) {
  const { GAME, endpoints, social, store, app, secret, withFlags, header } =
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
  document.body.classList.toggle("fc-display", display);
  const viewer: Viewer = { me: "", host: solo, solo, display };
  const history = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(session.kind === "room"
      ? { room: { code: session.code, token: session.token } }
      : {}),
    signedIn: social.isSignedIn,
    playerId: () => viewer.me,
    now: () => performance.now(),
  });

  return { viewer, history, session, code, display, solo, role, page };
}
type FlightSession = NonNullable<ReturnType<typeof beginSession>>;
export function connectFlight(
  room: FlightSession,
  callbacks: ChopperCallbacks,
) {
  const { page, code, session, role, solo, display } = room;
  const {
    GAME,
    assignment,
    endpoints,
    social,
    store,
    names,
    chosenAvatar,
    devSettings,
  } = page;
  const shared =
    !solo && role === "host" && store.getItem(names.shared) === "1";
  return new ChopperRuntime(
    code,
    assignment
      ? partySettings(assignment.pick.preset, assignment.shared)
      : { ...devSettings(), display: shared },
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
          humanAvatar: chosenAvatar(),
        },
  );
}
