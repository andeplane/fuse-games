import { validRoomCode } from "fuse-network-fe";
import { el } from "fuse-ui";
import { type Viewer } from "./presenter.js";
import { sessionFor } from "fuse-ui/room-session";
import { store, GAME, secret, app } from "./page-services.js";
import { header } from "./page-header.js";

export function createRoomAccess(solo: boolean) {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(header(), el("p", "Invalid room code", "fd-error"));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO";
  const role = session.kind === "room" ? session.role : "host";
  const display = role === "display";
  const viewer: Viewer = {
    me: "",
    host: solo || role === "host",
    solo,
    display,
    shared: false,
  };
  return { solo, code, display, viewer, role, session };
}
