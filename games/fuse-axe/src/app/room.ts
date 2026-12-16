import {
  PeerTransport,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { showInvalidRoomPage } from "fuse-ui";
import { AxeRuntime } from "../online/runtime.js";
import { createResultsHistory } from "fuse-ui/results-history";
import { HeldControls } from "./controls.js";
import { PendingPick } from "./flow.js";
import { type Viewer } from "./presenter.js";
import { sessionFor } from "./session.js";
import {
  GAME,
  endpoints,
  social,
  store,
  names,
  app,
  secret,
  withFlags,
} from "./page-services.js";
import { header } from "./page-header.js";
import type { RoomPage } from "./room-page.js";
import { createScreens } from "./room-screens.js";
import { roomEvents } from "./room-events.js";
import { listenForKeys } from "./room-keys.js";

export function room(solo: boolean): void {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    showInvalidRoomPage(app, header(), withFlags(endpoints.appUrl()));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    display = session.kind === "room" && session.role === "display",
    joinLink = endpoints.appUrl(`?room=${code}`);
  const coarse = matchMedia("(pointer: coarse)"),
    portrait = matchMedia("(orientation: portrait)");
  const viewer: Viewer = {
    me: "",
    host: solo,
    solo,
    display,
    touch: coarse.matches,
  };
  // The TV: the game as large as it goes, with the room's QR code in the header for a latecomer's phone.
  document.body.classList.toggle("fa-display", display);
  // Keys, touches and gamepads hold bits here; the runtime logs their changes while this device plays a hero.
  const controls = new HeldControls((bits) => runtime.input(bits));
  const page: RoomPage = {
    viewer,
    controls,
    solo,
    display,
    joinLink,
    code,
    over: false,
    tick: 0,
    pending: new PendingPick(),
    get runtime(): AxeRuntime {
      return runtime;
    },
    get main(): HTMLElement {
      return screens.main;
    },
    letGo() {
      screens.letGo();
    },
    leaveRoom,
  };
  const screens = createScreens(page, portrait);
  const { letGo } = screens;
  const resultsHistory = createResultsHistory({
    fetch: social.reportFetch,
    apiUrl: endpoints.apiUrl,
    gameId: GAME,
    ...(session.kind === "room"
      ? { room: { code, token: session.token } }
      : {}),
    signedIn: social.isSignedIn,
    playerId: () => (display ? "" : viewer.me),
    now: () => performance.now(),
  });
  let forceStop = false;
  function leaveRoom() {
    letGo();
    resultsHistory.close(
      () => ({
        receipts: runtime.roomState()?.history ?? [],
        confirmedTick: runtime.confirmedFrame()?.logTick ?? -1,
      }),
      () => {
        runtime.stop();
        if (!forceStop) location.href = withFlags(endpoints.appUrl());
      },
    );
  }
  const callbacks = roomEvents(page, screens, coarse, resultsHistory);
  const runtime = new AxeRuntime(
    code,
    {
      display:
        session.kind === "room" &&
        session.role === "host" &&
        store.getItem(names.shared) === "1",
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
  installRoomLifecycle(window, {
    stop: () => {
      forceStop = true;
      resultsHistory.dispose();
      runtime.stop();
    },
    destroy: () => stopPlaytestInput(),
    reload: () => location.reload(),
  });

  const stopPlaytestInput = listenForKeys(page, screens);
  runtime.start();
}
