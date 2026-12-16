import { playtestInputBlocked } from "fuse-ui/playtest-input";
import {
  PeerTransport,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import { MAX_PACKET_BYTES } from "fuse-netcode";
import { el } from "fuse-ui";
import { DEFAULT_SETTINGS, type DiceSettings } from "../game/index.js";
import { type Viewer } from "./presenter.js";
import { createReceiptReporter } from "fuse-ui/receipt-reporting";
import { dueReports } from "./reports.js";
import { DiceRuntime } from "./runtime.js";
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
import { createRoomUI, type RoomUI, type TableRoom } from "./room-ui.js";
import { tableCallbacks } from "./room-callbacks.js";

function keyboard(runtime: DiceRuntime, menu: RoomUI["menu"]) {
  document.addEventListener("keydown", (event) => {
    if (
      playtestInputBlocked(document) ||
      document.querySelector("dialog[open]")
    )
      return;
    // A focused control answers its own keys: Enter or Space on ROLL must not also HOLD, and Space must still press
    // START or REMATCH.
    if (
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLButtonElement ||
      menu.isOpen() ||
      event.repeat
    )
      return;
    const key = event.key.toLowerCase();
    if (key === " " || key === "r") {
      event.preventDefault();
      runtime.play("roll");
    } else if (key === "h" || key === "enter") runtime.play("hold");
  });
}

export function room(solo: boolean): void {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(header(), el("p", "Invalid room code", "dice-error"));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("dice-display", display);
  const viewer: Viewer = {
    me: "",
    host: solo,
    solo,
    display,
    shared: false,
  };

  const active: TableRoom = {
    viewer,
    solo,
    display,
    code,
    get runtime() {
      return runtime;
    },
    get settings() {
      return roomSettings;
    },
    set settings(value: DiceSettings) {
      roomSettings = value;
    },
  };
  const ui = createRoomUI(active);
  const { menu } = ui;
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
  const callbacks = tableCallbacks(active, ui, reportReceipts);
  const shared =
    !solo && role === "host" && store.getItem(names.shared) === "1";
  /** The room's settings as the last frame had them: the Shared TV tick changes one of them and keeps the rest. */
  let roomSettings: DiceSettings = { ...DEFAULT_SETTINGS, display: shared };
  const runtime = new DiceRuntime(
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
        },
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => menu.dispose(),
    reload: () => location.reload(),
  });
  keyboard(runtime, menu);
  runtime.start();
}
