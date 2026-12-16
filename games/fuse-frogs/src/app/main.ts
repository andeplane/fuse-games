import "fuse-ui/social.css";
import "fuse-ui/game-audio.css";
import "@fontsource/press-start-2p/latin.css";
import "fuse-ui/tokens.css";
import "fuse-ui/components.css";
import "fuse-ui/portal.css";
import "fuse-ui/results.css";
import "../render/render.css";
import "./fuseFrogs.css";
import { createRoom, validRoomCode } from "fuse-network-fe";
import { createLandingCard, el, enterSolo } from "fuse-ui";
import { roomFailure } from "fuse-ui/room-session";
import {
  GAME,
  query,
  endpoints,
  store,
  names,
  app,
  TAGLINE,
  GUIDE,
  header,
  withFlags,
} from "./page.js";
import { room } from "./room.js";

function landing(): void {
  const card = createLandingCard({
    howToPlay: GUIDE,
    background: async (host) =>
      (await import("./attract.js")).createAttract(host),
    title: "FUSE FROGS",
    tagline: TAGLINE,
    soloText: "PLAY",
    async onCreate() {
      const room = await createRoom(endpoints.apiUrl, fetch, GAME).catch(
        (error: unknown) => {
          throw new Error(
            roomFailure(error instanceof Error ? error.message : String(error)),
          );
        },
      );
      store.setItem(names.host(room.code), room.token);
      location.href = withFlags(`?room=${room.code}`);
    },
    onSolo: () => {
      enterSolo(window, withFlags("?solo=1"), () => room(true));
    },
    valid: validRoomCode,
    onJoin: (code) => {
      location.href = withFlags(`?room=${code}`);
    },
  });
  const back = el("a", "All games", "frogs-back");
  back.href = import.meta.env.BASE_URL;
  app.replaceChildren(header([back]), card.element);
}
if (query.get("solo") === "1") room(true);
else if (query.has("room")) room(false);
else landing();
