import { validRoomCode } from "fuse-network-fe";
import { el } from "fuse-ui";
import { sessionFor } from "./session.js";
import { store, GAME, secret, app, names } from "./page-services.js";
import { header } from "./page-header.js";

export function createRoomAccess() {
  const session = sessionFor(
    location.search,
    store,
    GAME,
    validRoomCode,
    secret,
  );
  if (session.kind !== "room") {
    app.replaceChildren(header(), el("p", "Invalid room code", "fl-error"));
    return;
  }
  const { code, role } = session,
    display = role === "display";
  if (!display) store.setItem(names.last, code);
  document.body.classList.toggle("fl-display", display);
  return { role, code, display, session };
}
