import { el } from "fuse-ui";
import { PeerTransport, validRoomCode } from "fuse-network-fe";
import { MAX_PACKET_BYTES, uuid } from "fuse-netcode";
import { DEFAULT_SETTINGS } from "../engine/index.js";
import { seatName } from "../online/names.js";
import { FuseroRuntime } from "../online/runtime.js";
import { sessionFor } from "fuse-ui/room-session";
import {
  GAME,
  app,
  store,
  names,
  social,
  endpoints,
  url,
  header,
} from "./app-shell.js";
import type { RoomContext } from "./room-context.js";
import { roomCallbacks } from "./room-callbacks.js";
import { createRoomUi } from "./room-ui.js";
import { bindKeyboard, startFrames } from "./room-frames.js";

export function room(solo: boolean) {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(
        location.search,
        store,
        GAME,
        validRoomCode,
        () => uuid().replaceAll("-", "") + uuid().replaceAll("-", ""),
      );
  if (session.kind === "invalid" || session.kind === "landing") {
    const back = el("a", "Back to Fusero");
    back.href = url();
    app.replaceChildren(
      header(),
      el("p", "Invalid room code. Return to the menu and try again."),
      back,
    );
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO";
  const display = session.kind === "room" && session.role === "display";
  const keyboardHeld = new Set<string>();
  const ctx: RoomContext = {
    me: "",
    host: solo,
    joined: false,
    last: undefined,
    code,
    solo,
    display,
    get runtime(): FuseroRuntime {
      return runtime;
    },
  };
  const ui = createRoomUi(ctx, keyboardHeld);
  const remembered = seatName(
    social.playerName(store.getItem(names.name)) ?? "",
  );

  const callbacks = roomCallbacks(ctx, ui, remembered);
  const runtime = new FuseroRuntime(
    code,
    {
      ...DEFAULT_SETTINGS,
      display:
        !solo &&
        !display &&
        session.kind === "room" &&
        session.role === "host" &&
        store.getItem(names.shared) === "1",
    },
    callbacks,
    session.kind === "room"
      ? {
          displayOnly: display,
          transport: (events) =>
            social.transport(
              code,
              session.token,
              events,
              (next) =>
                new PeerTransport(code, session.token, next, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
        }
      : { humanName: remembered ?? undefined, autoStartSolo: false },
  );

  bindKeyboard(ui, keyboardHeld);
  startFrames(ui, ctx);
}
