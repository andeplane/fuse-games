import { MAX_PACKET_BYTES, uuid } from "fuse-netcode";
import {
  PeerTransport,
  installRoomLifecycle,
  validRoomCode,
} from "fuse-network-fe";
import { createBackLink, el } from "fuse-ui";
import { DEFAULT_SETTINGS } from "../game/index.js";
import { FREE_WORKSHOP } from "../game/machine.js";
import { readLocalWorkshop } from "./local-workshop.js";
import { IncredibleFuseRuntime } from "./runtime.js";
import { sessionFor } from "./session.js";
import {
  GAME,
  app,
  endpoints,
  header,
  landing,
  names,
  pageUrl,
  query,
  social,
  store,
} from "./workshop-page.js";
import { mountWorkshop, type Workshop } from "./workshop-ui.js";
import { workshopCallbacks } from "./workshop-callbacks.js";

function workshopSettings(session: ReturnType<typeof sessionFor>) {
  const solo = session.kind === "solo";
  const initialPuzzle = Number(query.get("puzzle"));
  return {
    ...DEFAULT_SETTINGS,
    display:
      session.kind === "room" &&
      session.role === "host" &&
      store.getItem(names.shared) === "1",
    puzzleIndex:
      solo &&
      Number.isInteger(initialPuzzle) &&
      initialPuzzle >= 0 &&
      initialPuzzle <= FREE_WORKSHOP
        ? initialPuzzle
        : 0,
  };
}
export function workshop() {
  const session = sessionFor(
    location.search,
    store,
    GAME,
    validRoomCode,
    () => uuid().replaceAll("-", "") + uuid().replaceAll("-", ""),
  );
  if (session.kind === "invalid") {
    app.replaceChildren(
      header(),
      el("p", "Invalid room code"),
      createBackLink({ href: pageUrl() }),
    );
    return;
  }
  if (session.kind === "landing") return landing(workshop);
  const solo = session.kind === "solo";
  const display = session.kind === "room" && session.role === "display";
  const code = session.kind === "room" ? session.code : "SOLO";
  const settings = workshopSettings(session);
  const openingFile =
    solo &&
    settings.puzzleIndex === FREE_WORKSHOP &&
    query.get("local") === "1";
  const blueprint = openingFile ? readLocalWorkshop() : undefined;
  if (openingFile && !blueprint) {
    app.replaceChildren(
      header(),
      el(
        "p",
        "This tab has no saved machine. Open the file again from Single player.",
      ),
      createBackLink({ href: pageUrl() }),
    );
    return;
  }
  const room: Workshop = {
    code,
    session,
    display,
    solo,
    settings,
    me: "",
    ownSeat: undefined,
    get runtime() {
      return runtime;
    },
  };
  const ui = mountWorkshop(room);
  const { menu, playScreen, bench, layout } = ui;
  const { callbacks, cancelCelebration } = workshopCallbacks(room, ui);
  const runtime = new IncredibleFuseRuntime(
    code,
    settings,
    callbacks,
    session.kind === "room"
      ? {
          displayOnly: display,
          transport: (events) =>
            social.transport(
              code,
              session.token,
              events,
              (handlers) =>
                new PeerTransport(code, session.token, handlers, {
                  apiUrl: endpoints.apiUrl,
                  gameId: GAME,
                  maxFastBytes: MAX_PACKET_BYTES,
                }),
            ),
        }
      : {
          humanName: social.playerName(store.getItem(names.name)) ?? undefined,
        },
    blueprint,
  );
  installRoomLifecycle(window, {
    stop: () => runtime.stop(),
    destroy: () => {
      cancelCelebration();
      menu.dispose();
      playScreen.destroy();
      bench.dispose();
      layout.dispose();
    },
    reload: () => location.reload(),
  });
  runtime.start();
}
