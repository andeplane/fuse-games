import { validRoomCode } from "fuse-network-fe";
import { uuid } from "fuse-netcode";
import { assignment, GAME } from "./room-environment.js";
import { partyRoomSession } from "fuse-ui/party-game";
import { safeStore, sessionFor } from "./session.js";

export function browserSession(params: URLSearchParams) {
  const store = safeStore(() => localStorage);
  const session = assignment
    ? partyRoomSession(assignment)
    : params.get("party") === "1"
      ? { kind: "invalid" as const, code: "" }
      : sessionFor(location.search, store, GAME, validRoomCode, () =>
          `${uuid()}${uuid()}`.replaceAll("-", ""),
        );

  return { store, session };
}
