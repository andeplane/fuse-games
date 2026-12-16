import { CONTROLS, TOUCH_CONTROLS } from "./controls.js";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { createLandingCard, el, enterSolo } from "fuse-ui";
import { roomFailure } from "fuse-ui/room-session";
import {
  GOAL,
  endpoints,
  GAME,
  store,
  names,
  localUrl,
  app,
} from "./page-services.js";
import { header } from "./room-header.js";

export function landing(room: (solo: boolean) => void): void {
  const card = createLandingCard({
    howToPlay: {
      goal: GOAL,
      controls: CONTROLS,
      touchControls: TOUCH_CONTROLS,
    },
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "Dockside",
    tagline: "Take the bridge. Get your convoy through Canal Lock.",
    soloText: "SOLO PRACTICE",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = localUrl(`?room=${room.code}`);
    },
    onSolo: () => {
      enterSolo(window, localUrl("?solo=1"), () => room(true));
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = localUrl(`?room=${code}`);
    },
  });
  const back = el("a", "All games", "dockside-back");
  back.href = import.meta.env.BASE_URL;
  app.replaceChildren(header([back]), card.element);
}
