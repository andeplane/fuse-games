import { createPartyGame, partyGameSession } from "fuse-ui/party-game";
import { PeerTransport, validRoomCode } from "fuse-network-fe";
import { MAX_PACKET_BYTES, browserDependencies } from "fuse-netcode";
import { showInvalidRoomPage } from "fuse-ui";
import { BATTLE_MODE, type Library } from "../engine/index.js";
import {
  SESSION_LENGTHS,
  createFusemaniaGame,
  type Settings,
} from "../online/game.js";
import {
  FusemaniaRuntime,
  type FusemaniaCallbacks,
} from "../online/runtime.js";
import { partySongSettings } from "./party.js";
import { type Viewer } from "./presenter.js";
import { sessionFor } from "./session.js";
import type { createPauseClock } from "./pause.js";
import {
  GAME,
  endpoints,
  social,
  store,
  names,
  app,
  secret,
  withFlags,
} from "./page-services.js";
import { header } from "./page-header.js";
import { type Choice, useLibrary, chosen } from "./song-catalog.js";

export function prepareRoom(
  mode: "solo" | "room",
  library: Library,
  first?: Choice,
) {
  const solo = mode === "solo";
  useLibrary(library);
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
  document.body.classList.toggle("fm-display", display);
  const viewer: Viewer = { me: "", host: solo, solo, display };
  const assignment = !solo ? partyGameSession(GAME) : undefined;
  const party = createPartyGame(assignment);
  const choice = initialSettings({ assignment, solo, library, role, first });
  return { session, solo, library, code, display, viewer, party, choice };
}
export type Room = NonNullable<ReturnType<typeof prepareRoom>>;
export function connectRoom(
  { session, solo, library, code, display, party, choice }: Room,
  callbacks: FusemaniaCallbacks,
  pauseClock: ReturnType<typeof createPauseClock>,
) {
  return new FusemaniaRuntime(
    code,
    choice,
    callbacks,
    // A solo battle needs someone to throw things at: three AI rivals.
    createFusemaniaGame(library, solo && choice.mode === BATTLE_MODE ? 3 : 0),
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
          displayOnly: display && !party,
        }
      : {
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
          // Alone, the room keeps this page's time, and that can stand still.
          dependencies: { ...browserDependencies, now: pauseClock.now },
        },
  );
}

function initialSettings({
  assignment,
  solo,
  library,
  role,
  first,
}: {
  assignment: ReturnType<typeof partyGameSession>;
  solo: boolean;
  library: Library;
  role: string;
  first: Choice | undefined;
}) {
  const storedSongs = Number(store.getItem(names.songs));
  const choice: Settings = assignment
    ? partySongSettings(library, assignment)
    : {
        display:
          !solo && role === "host" && store.getItem(names.shared) === "1",
        songs: !solo && SESSION_LENGTHS.includes(storedSongs) ? storedSongs : 1,
        random: !solo && store.getItem(names.order) === "random",
        ...(first ?? chosen(library)),
      };
  return choice;
}
