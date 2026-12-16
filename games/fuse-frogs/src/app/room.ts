import {
  PeerTransport,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES, browserDependencies } from "fuse-netcode";
import { el } from "fuse-ui";
import { DEFAULT_SETTINGS, type FuseFrogsSettings } from "../game/index.js";
import { type Viewer } from "./presenter.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import { FuseFrogsRuntime } from "./runtime.js";
import { createPauseClock } from "./pause.js";
import { createBest } from "./best.js";
import { sessionFor } from "fuse-ui/room-session";
import {
  GAME,
  endpoints,
  social,
  store,
  names,
  secret,
  app,
  header,
} from "./page.js";
import { buildRoomUI, type FrogRoom } from "./room-ui.js";
import { roomCallbacks } from "./room-callbacks.js";
import { RunScreen, installProbe } from "./run-screen.js";

function gestures(stage: HTMLElement) {
  // A pinch or a double tap must never zoom the frogs away from under the fingers.
  for (const type of ["gesturestart", "gesturechange", "dblclick"])
    stage.addEventListener(type, (event) => event.preventDefault());
  stage.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length > 1) event.preventDefault();
    },
    { passive: false },
  );
  stage.addEventListener("contextmenu", (event) => event.preventDefault());
}

export function room(solo: boolean): void {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(header(), el("p", "Invalid room code", "frogs-error"));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("frogs-display", display);
  const viewer: Viewer = {
    me: "",
    host: solo,
    solo,
    display,
    shared: false,
  };
  /** Alone, the room keeps this page's time, and that can stand still: a pause (Fusemania's clock). */
  const pauseClock = createPauseClock(() => performance.now());
  const best = createBest(store);

  const access: FrogRoom = {
    viewer,
    solo,
    display,
    code,
    pauseClock,
    best,
    get runtime() {
      return runtime;
    },
    get settings() {
      return roomSettings;
    },
    set settings(value: FuseFrogsSettings) {
      roomSettings = value;
    },
  };
  const ui = buildRoomUI(access, () => screen.pause());
  const { menu, board, stage } = ui;
  const screen = new RunScreen(access, ui);
  screen.start();
  // ---- the runtime ----
  const reportReceipts = createReceiptReporter({
    due: dueReports,
    gameId: GAME,
    display: role === "display",
    scope:
      session.kind === "room"
        ? { kind: "room", code, token: session.token }
        : { kind: "solo", signedIn: () => social.isSignedIn() },
    apiUrl: endpoints.apiUrl,
    fetch: social.reportFetch,
    playerId: () => viewer.me,
    confirmedTick: () => runtime.confirmedTick(),
  });
  const callbacks = roomCallbacks(access, ui, screen, reportReceipts);
  const shared =
    !solo && role === "host" && store.getItem(names.shared) === "1";
  /** The room's settings as the last frame had them: the Shared TV tick changes one of them and keeps the rest. */
  let roomSettings: FuseFrogsSettings = {
    ...DEFAULT_SETTINGS,
    display: shared,
  };
  const runtime = new FuseFrogsRuntime(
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
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
          // Alone, the room keeps this page's time, and that can stand still.
          dependencies: { ...browserDependencies, now: pauseClock.now },
        },
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      menu.dispose();
      board.destroy();
    },
    reload: () => location.reload(),
  });
  // Nobody is watching the frogs: a solo run waits for RESUME.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) screen.pause();
  });
  window.addEventListener("pagehide", () => screen.pause());

  gestures(stage);
  installProbe(access, ui, screen);
  runtime.start();
}
