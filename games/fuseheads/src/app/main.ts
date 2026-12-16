import "./styles.js";
import { requestedRoomSlot } from "fuse-ui";
import { PeerTransport, installRoomLifecycle } from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import {
  DEFAULT_SETTINGS,
  seatName,
  type FuseheadsSettings,
} from "../game/index.js";
import { FuseheadsRuntime, type FuseheadsCallbacks } from "./runtime.js";
import { NOT_OPEN, roomFailure } from "./session.js";
import { GAME, endpoints, social, store, names, query } from "./page.js";
import { landing } from "./landing.js";
import { mountRoom, bindKeys } from "./room-screen.js";
import { createRoomView } from "./room-view.js";
import { trackMatch } from "./match-tracking.js";
import { roomSession, type RoomSession } from "./room-session.js";

function connect(
  { code, session, display, resume, localPair }: RoomSession,
  roomSettings: FuseheadsSettings,
  callbacks: FuseheadsCallbacks,
) {
  return new FuseheadsRuntime(
    code,
    roomSettings,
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
          ...(resume ? { resume } : {}),
          ...(localPair
            ? {
                localPlayers: [
                  social.playerName(store.getItem(names.name)) || "Player 1",
                  "Player 2",
                ],
              }
            : {}),
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
        },
  );
}

function room(solo: boolean): void {
  const startSession = roomSession(solo);
  if (!startSession) return;
  const { resume, role, display } = startSession;
  document.body.classList.toggle("fuseheads-display", display);
  const viewer = {
    me: "",
    host: solo,
    solo,
    display,
    shared: false,
  };
  const screen = mountRoom(
    startSession,
    solo,
    () => runtime,
    () => roomSettings,
  );
  const { status, live, menu, playScreen, nameEntry, say } = screen;
  const view = createRoomView(screen, viewer);
  const {
    syncControl,
    updateMenu,
    showRoomScreen,
    showLobby,
    showLevel,
    showResults,
  } = view;
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );
  let joinSent = false;
  const { recordPlay, saveProgress, reportResults } = trackMatch(
    startSession,
    viewer,
    () => runtime,
  );
  function joinRememberedSeat(askName: boolean, seated: boolean) {
    if (askName && remembered && !joinSent) {
      joinSent = true;
      runtime.command({
        type: "join",
        slot: requestedRoomSlot(nameEntry.form),
        name: remembered,
      });
    }
    if (seated) joinSent = false;
  }
  const callbacks: FuseheadsCallbacks = {
    state(frame, settings) {
      recordPlay(frame, settings);
      viewer.shared = settings.display;
      roomSettings = settings;
      const lobbyOpen = frame.phase === "lobby";
      const seat = frame.players.find((player) => player.id === viewer.me);
      const seated = Boolean(seat) && !display;
      const askName = lobbyOpen && !display && !seated;
      screen.setOwnSeat(lobbyOpen ? seat : undefined);
      const state = runtime.roomState();
      syncControl(frame, seat, seated);
      const controller = viewer.shared && seated;
      updateMenu({ controller, seated, lobbyOpen });
      showRoomScreen(frame, { controller, lobbyOpen, askName });
      if (lobbyOpen) showLobby(frame, settings);
      saveProgress(frame);
      showLevel(frame, seat, controller);
      showResults(frame);
      joinRememberedSeat(askName, seated);
      reportResults(state);
    },
    event() {
      // A rollback can correct the frame after the first presentation.
    },
    status(text) {
      const shown = roomFailure(text);
      say(shown, shown === text ? "info" : "error");
    },
    ready(id, host) {
      viewer.me = id;
      viewer.host = host;
    },
    ended() {
      say("Room ended", "error", true);
      playScreen.update(false);
      // A service that does not host this game closes the socket the same way: its game routes say which it was.
      void fetch(endpoints.apiUrl(`/api/games/${GAME}/leaderboard`))
        .then(async (response) => {
          const body = (await response.json()) as { error?: unknown };
          const text = roomFailure(String(body.error ?? ""));
          if (text === NOT_OPEN) {
            status.show(text, "error");
            live.show(text, "error");
          }
        })
        .catch(() => {
          /* offline: "Room ended" stands */
        });
    },
  };
  const shared =
    !solo && role === "host" && store.getItem(names.shared) === "1";
  /** The room's settings as the last frame had them: the Shared TV tick changes one of them and keeps the rest. */
  let roomSettings: FuseheadsSettings = {
    ...DEFAULT_SETTINGS,
    display: shared,
    pack:
      resume?.pack ?? (query.get("pack") === "bonus" ? "bonus" : "original"),
  };
  const runtime = connect(startSession, roomSettings, callbacks);
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      playScreen.destroy();
      view.stop();
      menu.dispose();
    },
    reload: () => location.reload(),
  });
  bindKeys(screen, view.canControl);
  runtime.start();
}

if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing(() => room(true));
