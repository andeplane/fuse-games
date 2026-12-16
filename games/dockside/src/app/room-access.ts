import { validRoomCode } from "fuse-network-fe";
import { el } from "fuse-ui";
import { sessionFor } from "fuse-ui/room-session";
import { store, GAME, secret, app } from "./page-services.js";
import { header } from "./room-header.js";

export function createRoomAccess(solo: boolean) {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(
      header(),
      el("p", "Invalid room code", "dockside-error"),
    );
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("dockside-display", display);
  const viewer = {
    me: "",
    host: solo,
    solo,
    display,
    shared: false,
  };
  return { code, solo, role, session, viewer, display };
}
