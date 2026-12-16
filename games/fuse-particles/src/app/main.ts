import "./styles.js";
import { el } from "fuse-ui";
import { setPhoneGamePlaying } from "fuse-ui/embedded";
import {
  PeerTransport,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { DEFAULT_SETTINGS, type FuseParticlesSettings } from "../game/index.js";
import { matchTracking } from "./match-tracking.js";
import {
  FuseParticlesRuntime,
  type FuseParticlesCallbacks,
} from "./runtime.js";
import { roomFailure, sessionFor } from "./session.js";
import {
  GAME,
  endpoints,
  social,
  store,
  names,
  secret,
  app,
  query,
  header,
  landing,
} from "./page.js";
import { mountRoom, bindKeys } from "./room-screen.js";
import { createRoomView } from "./room-view.js";

function room(solo: boolean) {
  const session = sessionFor(
    location.search,
    store,
    GAME,
    validRoomCode,
    secret,
  );
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(header(), el("p", "Invalid room code"));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO";
  const display = session.kind === "room" && session.role === "display";
  let me = "",
    host = solo;
  let settings: FuseParticlesSettings = {
    ...DEFAULT_SETTINGS,
    display:
      session.kind === "room" &&
      session.role === "host" &&
      store.getItem(names.shared) === "1",
  };
  let lastFrame: Parameters<FuseParticlesCallbacks["state"]>[0] | undefined;
  const { recordPlay, reportResults } = matchTracking(
    session,
    code,
    display,
    solo,
    () => runtime,
  );
  const screen = mountRoom(code, solo, display, settings, () => runtime);
  const { menu, lobbyUi, status, live } = screen;
  const { showRoomScreen, updateMenu, showBattle, showResults } =
    createRoomView(screen, display);

  const callbacks: FuseParticlesCallbacks = {
    ready(id, manager) {
      me = id;
      host = manager;
    },
    status(text) {
      const shown = roomFailure(text);
      if (!solo || shown !== text)
        status.show(shown, shown === text ? "info" : "error");
      live.show(shown, shown === text ? "info" : "error");
    },
    ended() {
      setPhoneGamePlaying(document, false);
      status.show("Room ended", "error");
      live.show("Room ended", "error");
    },
    event() {},
    state(frame, roomSettings) {
      lastFrame = frame;
      settings = roomSettings;
      const isHost = host || frame.managerId === me;
      const inLobby = frame.phase === "lobby";
      const state = runtime.roomState();
      const confirmedTick = runtime.confirmedTick();
      const resultConfirmed =
        state?.stage === "over" && state.decidedTick <= confirmedTick;
      const fighter = frame.fighters.findIndex((seat) => seat.id === me);
      lobbyUi.update(frame, roomSettings, me, isHost);
      recordPlay(frame, me, settings);
      showRoomScreen(frame, inLobby);
      updateMenu(frame, isHost, resultConfirmed, fighter, settings);
      showBattle(frame, fighter);
      showResults(frame, state, resultConfirmed, isHost, me);
      reportResults(me, state, confirmedTick);
    },
  };
  const runtime = new FuseParticlesRuntime(
    code,
    settings,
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
          autoStartSolo: false,
        },
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      setPhoneGamePlaying(document, false);
      lobbyUi.dispose();
      menu.dispose();
    },
    reload: () => location.reload(),
  });
  bindKeys(screen, display, () => lastFrame?.phase === "running");
  runtime.start();
}

if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing(() => room(true));
