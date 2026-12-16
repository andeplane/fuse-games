import type { Frame } from "fuse-netcode";
import { type View } from "../online/index.js";
import { type UnitSnap } from "./highlight.js";
import { FRESH, type Progress } from "./tutorial.js";
import { type PageModel } from "./presenter.js";

import { validRoomCode } from "fuse-network-fe";
import { el } from "fuse-ui";
import { lessonById } from "./tutorial.js";
import { type Viewer } from "./presenter.js";
import { sessionFor } from "./session.js";
import { store, GAME, secret, app, query } from "./page-services.js";
import { header } from "./page-bar.js";

export function createRoomAccess(solo: boolean) {
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(header(), el("p", "Invalid room code", "kf-error"));
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  document.body.classList.toggle("kf-display", display);
  const viewer: Viewer = { me: "", solo, display };
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  // A tutorial lesson (`?solo=1&tutorial=<id>`): an ordinary solo room the page steers into the lesson's seat.
  const lesson = solo ? lessonById(query.get("tutorial")) : undefined;
  return {
    coarse,
    solo,
    code,
    lesson,
    display,
    role,
    session,
    viewer,
  };
}

export class RoundState {
  lastFrame: Frame<View> | undefined;
  // The outline on this device's unit: until when, and the unit as the last frame showed it.
  highlightEnd = 0;
  lastSnap: UnitSnap | undefined;
  attacks = 0;
  presses = 0;
  progress: Progress = FRESH;
  lessonMatch = "";
  asked = { key: "", at: 0 };
  recorded: { seconds: number; best: number } | undefined;

  model: PageModel | undefined;
  /** The countdown digit last beeped, so a card redrawn every frame still beeps once a second. */
  countBeat = "";
}
