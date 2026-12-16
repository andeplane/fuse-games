import { validRoomCode } from "fuse-network-fe";
import { showInvalidRoomPage } from "fuse-ui";
import { type Viewer } from "./presenter.js";
import { sessionFor } from "fuse-ui/room-session";
import {
  store,
  GAME,
  secret,
  app,
  withFlags,
  endpoints,
} from "./page-services.js";
import { header } from "./page-header.js";

export function createRoomAccess(solo: boolean) {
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
  document.body.classList.toggle("ff-display", display);
  const viewer: Viewer = { me: "", host: solo, solo, display };
  return { session, viewer, code, solo, display, role };
}
