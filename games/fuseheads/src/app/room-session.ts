import { el } from "fuse-ui";
import { validRoomCode } from "fuse-network-fe";
import { sessionFor } from "./session.js";
import { GAME, store, secret, app, query, readSave, header } from "./page.js";

export type RoomSession = NonNullable<ReturnType<typeof roomSession>>;
export type Viewer = {
  me: string;
  host: boolean;
  solo: boolean;
  display: boolean;
  shared: boolean;
};
export function roomSession(solo: boolean) {
  const resume = solo && query.has("continue") ? readSave() : undefined;
  const localPair =
    solo &&
    (resume ? resume.players.length === 2 : query.get("players") === "2");
  const session = solo
    ? ({ kind: "solo" } as const)
    : sessionFor(location.search, store, GAME, validRoomCode, secret);
  if (session.kind === "invalid" || session.kind === "landing") {
    app.replaceChildren(
      header(),
      el("p", "Invalid room code", "fuseheads-error"),
    );
    return;
  }
  const code = session.kind === "room" ? session.code : "SOLO",
    role = session.kind === "room" ? session.role : "host",
    display = role === "display";
  return { resume, localPair, session, code, role, display };
}
