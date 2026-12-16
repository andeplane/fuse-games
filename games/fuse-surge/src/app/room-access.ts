import { validRoomCode } from "fuse-network-fe";
import { el } from "fuse-ui";
import { createSfx } from "./audio.js";
import { type Viewer } from "./presenter.js";
import { sessionFor } from "./session.js";
import {
  store,
  GAME,
  secret,
  withFlags,
  endpoints,
  app,
  audio,
} from "./page-services.js";
import { header } from "./game-header.js";

export function createRoomAccess(solo: boolean) {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    const back = el("a", "← BACK", "fs-back");
    back.href = withFlags(endpoints.appUrl());
    app.replaceChildren(
      header([back]),
      el("p", "That is not a room code: check it and try again.", "fs-error"),
    );
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("fs-display", display);
  const viewer: Viewer = { me: "", host: solo, solo, display };
  const sfx = createSfx(audio);
  return { solo, code, viewer, sfx, display, session, role };
}
