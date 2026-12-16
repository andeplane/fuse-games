import { createShell } from "./shell.js";
import {
  createEndpoints,
  PeerTransport,
  validRoomCode,
  installRoomLifecycle,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES, uuid } from "fuse-netcode";
import { el } from "fuse-ui";
import { createGameSocial } from "fuse-ui/social";
import { startGameAnalytics, createPlayMetrics } from "fuse-ui/play-metrics";
import { cyberfuseGame, seatName } from "../game/index.js";
import { present } from "./presentation.js";
import { setupRoom, type RoomContext, type RoomView } from "./room.js";
import { landing, initialSettings } from "./landing.js";
import { CyberfuseRuntime, type CyberfuseCallbacks } from "./runtime.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import {
  safeStore,
  keys,
  sessionFor,
  roomFailure,
  type Session,
} from "./session.js";

const GAME = cyberfuseGame.id;
const app = document.querySelector<HTMLElement>("#app")!;
const base = import.meta.env.BASE_URL,
  apiOrigin = import.meta.env.VITE_API_ORIGIN;
const endpoints = createEndpoints(
  { basePath: base + "cyberfuse/", apiOrigin },
  location.origin,
);
const analytics = startGameAnalytics(GAME);
const reportPlay = createPlayMetrics(analytics.track, () => performance.now());
const social = createGameSocial({
  gameId: GAME,
  base,
  apiOrigin,
  document,
  window,
  fetch: (input, init) => fetch(input, init),
  track: analytics.track,
});
const store = safeStore(() => localStorage),
  names = keys(GAME);
let query = new URLSearchParams(location.search);
const background = async (host: HTMLElement) =>
  (await import("./attract.js")).createAttract(host);
const home = (qs = "") => {
  const url = new URL(endpoints.appUrl(qs), location.href);
  for (const flag of ["mute", "probe"])
    if (query.has(flag)) url.searchParams.set(flag, "");
  return url.href;
};
const { audio, header } = createShell({
  gameId: GAME,
  base,
  social,
  home,
  forceMute: query.has("mute"),
});

function runtimeOptions(
  session: Session,
  code: string,
  couch: boolean,
  display: boolean,
): ConstructorParameters<typeof CyberfuseRuntime>[3] {
  return session.kind === "room"
    ? {
        displayOnly: display,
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
      }
    : {
        ...(couch
          ? {
              localPlayers: [
                social.playerName(store.getItem(names.name)) ?? "Player 1",
                "Player 2",
              ],
              autoStartSolo: false,
            }
          : {}),
        humanName: social.playerName(store.getItem(names.name)) ?? undefined,
      };
}

function installProbe(runtime: CyberfuseRuntime, view: RoomView) {
  if (
    query.has("probe") &&
    ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
  )
    Reflect.set(window, "__cyberfuseProbe", () => {
      const room = runtime.roomState(),
        metrics = runtime.metrics();
      return {
        phase: room?.stage,
        round: room?.round,
        objective: room?.world?.objective,
        tick: room?.tick,
        self: view.me,
        hashChecks: metrics.hashChecks,
        mismatches: metrics.mismatches,
        actors:
          room?.world?.actors.map(({ seat, x, y, hp, weapon, lastShot }) => ({
            seat,
            x,
            y,
            hp,
            weapon,
            lastShot,
          })) ?? [],
      };
    });
}

function room() {
  const session = sessionFor(
    location.search,
    store,
    GAME,
    validRoomCode,
    () => uuid().replaceAll("-", "") + uuid().replaceAll("-", ""),
  );
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(header(), el("p", "Invalid room code"));
    return;
  }
  const solo = session.kind === "solo",
    code = session.kind === "room" ? session.code : "SOLO",
    display = session.kind === "room" && session.role === "display";
  const couch = solo && query.get("local") === "2";
  const context: RoomContext = {
    code,
    solo,
    display,
    couch,
    settings: initialSettings(solo, query, { store, names }),
    audio,
    home,
    app,
    store,
    names,
    social,
    endpoints,
    header,
    background,
    reportPlay,
    me: "",
    manager: solo,
    phase: "",
    get runtime(): CyberfuseRuntime {
      return runtime;
    },
  };
  const view = setupRoom(context);
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display,
    scope:
      session.kind === "room"
        ? { kind: "room", code, token: session.token }
        : { kind: "solo", signedIn: () => !couch && social.isSignedIn() },
    apiUrl: endpoints.apiUrl,
    fetch: social.reportFetch,
    playerId: () => view.me,
    confirmedTick: () => runtime.confirmedTick(),
  });

  view.remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  const callbacks: CyberfuseCallbacks = {
    state(frame, current) {
      present(view, frame, current);
      reportReceipts(runtime.roomState());
    },
    event() {},
    status(message) {
      view.say(roomFailure(message));
    },
    ready(id, host) {
      view.me = id;
      view.manager = host;
    },
    ended() {
      view.say("Room ended", "error");
      view.playScreen.destroy();
    },
  };

  const runtime: CyberfuseRuntime = new CyberfuseRuntime(
    code,
    view.settings,
    callbacks,
    runtimeOptions(session, code, couch, display),
  );
  installProbe(runtime, view);
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: view.mission.dispose,
    reload: () => location.reload(),
  });
  runtime.start();
}
if (query.has("room") || query.get("solo") === "1") room();
else
  landing({
    app,
    home,
    store,
    names,
    endpoints,
    background,
    header,
    enter(params) {
      query = params;
      room();
    },
  });
